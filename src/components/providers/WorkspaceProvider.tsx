"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useToast } from "./ToastProvider";
import type {
  InventoryTransaction,
  OrderStatus,
  ProductionOrder,
  Profile,
  QsBoqItem,
  QsPayment,
  QsProject,
  WarehouseInventory,
} from "@/lib/types";

export type RealtimeStatus = "connecting" | "connected" | "disconnected";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface PushNotificationState {
  supported: boolean;
  isIosBrowserNotInstalled: boolean;
  subscribed: boolean;
  busy: boolean;
  testing: boolean;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  testPush: () => Promise<void>;
}

interface WorkspaceContextValue {
  currentProfile: Profile;
  profiles: Profile[];
  profileMap: Record<string, Profile>;
  orders: ProductionOrder[];
  inventory: WarehouseInventory[];
  transactions: InventoryTransaction[];
  qsProjects: QsProject[];
  qsBoqItems: QsBoqItem[];
  qsPayments: QsPayment[];
  qsReady: boolean;
  loading: boolean;
  realtimeStatus: RealtimeStatus;
  refreshAll: () => Promise<void>;
  upsertOrderLocal: (order: ProductionOrder) => void;
  push: PushNotificationState;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const QS_ACCESS_ROLES = new Set(["QS", "MANAGER", "ACCOUNTANT", "GM"]);

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    (err.message ?? "").toLowerCase().includes("could not find the table") ||
    (err.message ?? "").toLowerCase().includes("does not exist")
  );
}

export function WorkspaceProvider({
  initialProfile,
  children,
}: {
  initialProfile: Profile;
  children: React.ReactNode;
}) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { showToast } = useToast();

  const currentProfile = initialProfile;
  const canAccessQs = QS_ACCESS_ROLES.has(currentProfile.role);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [inventory, setInventory] = useState<WarehouseInventory[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [qsProjects, setQsProjects] = useState<QsProject[]>([]);
  const [qsBoqItems, setQsBoqItems] = useState<QsBoqItem[]>([]);
  const [qsPayments, setQsPayments] = useState<QsPayment[]>([]);
  const [qsReady, setQsReady] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeStatus>("connecting");

  // Push Notification single shared state (tránh đăng ký lặp 3 lần từ sidebar/topbar/banner)
  const [pushSupported, setPushSupported] = useState(false);
  const [isIosBrowserNotInstalled, setIsIosBrowserNotInstalled] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);

  const refreshSeqRef = useRef(0);
  const orderStatusMapRef = useRef<Record<string, OrderStatus>>({});
  const wasDisconnectedRef = useRef(false);

  const profileMap = useMemo(() => {
    const map: Record<string, Profile> = {};
    for (const p of profiles) {
      map[p.id] = p;
    }
    return map;
  }, [profiles]);

  const upsertOrderLocal = useCallback((order: ProductionOrder) => {
    orderStatusMapRef.current[order.id] = order.status;
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === order.id);
      if (idx === -1) return [order, ...prev];
      const next = [...prev];
      next[idx] = order;
      return next;
    });
  }, []);

  const refreshAll = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    setLoading(true);
    try {
      const corePromises = Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .order("full_name", { ascending: true }),
        supabase
          .from("production_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("warehouse_inventory")
          .select("*")
          .order("pet_code", { ascending: true })
          .order("thickness_mm", { ascending: true }),
        supabase
          .from("inventory_transactions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      const qsPromises = canAccessQs
        ? Promise.all([
            supabase
              .from("qs_projects")
              .select("*")
              .order("created_at", { ascending: false })
              .limit(300),
            supabase
              .from("qs_boq_items")
              .select("*")
              .order("sort_order", { ascending: true })
              .limit(2000),
            supabase
              .from("qs_payments")
              .select("*")
              .order("created_at", { ascending: true })
              .limit(1000),
          ])
        : Promise.resolve(null);

      const [[profilesRes, ordersRes, invRes, txRes], qsResults] =
        await Promise.all([corePromises, qsPromises]);

      // Hủy kết quả cũ nếu đã có lượt refreshAll mới hơn
      if (seq !== refreshSeqRef.current) return;

      if (profilesRes.error || ordersRes.error || invRes.error) {
        const firstErr =
          profilesRes.error?.message ||
          ordersRes.error?.message ||
          invRes.error?.message ||
          "Không thể đồng bộ dữ liệu xưởng.";
        showToast({
          type: "error",
          title: "Lỗi đồng bộ dữ liệu xưởng",
          description: firstErr,
        });
      }

      if (profilesRes.data) setProfiles(profilesRes.data as Profile[]);
      if (ordersRes.data) {
        const loadedOrders = ordersRes.data as ProductionOrder[];
        const nextStatusMap: Record<string, OrderStatus> = {};
        for (const o of loadedOrders) nextStatusMap[o.id] = o.status;
        orderStatusMapRef.current = nextStatusMap;
        setOrders(loadedOrders);
      }
      if (invRes.data) setInventory(invRes.data as WarehouseInventory[]);
      if (txRes.data) setTransactions(txRes.data as InventoryTransaction[]);

      if (canAccessQs && qsResults) {
        const [qsProjRes, qsBoqRes, qsPayRes] = qsResults;
        if (qsProjRes.error) {
          if (isMissingTableError(qsProjRes.error)) {
            setQsReady(false);
            setQsProjects([]);
            setQsBoqItems([]);
            setQsPayments([]);
          } else {
            showToast({
              type: "warning",
              title: "Tạm chưa tải được dữ liệu QS",
              description: qsProjRes.error.message,
            });
          }
        } else {
          setQsReady(true);
          if (qsProjRes.data) setQsProjects(qsProjRes.data as QsProject[]);
          if (!qsBoqRes.error && qsBoqRes.data) {
            setQsBoqItems(qsBoqRes.data as QsBoqItem[]);
          }
          if (!qsPayRes.error && qsPayRes.data) {
            setQsPayments(qsPayRes.data as QsPayment[]);
          }
        }
      }
    } catch (err) {
      if (seq !== refreshSeqRef.current) return;
      showToast({
        type: "error",
        title: "Không thể tải dữ liệu xưởng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [supabase, showToast, canAccessQs]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Shared Web Push initialization (runs ONCE per session)
  const vapidPublicKey = (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""
  ).trim();

  const syncSubscriptionToServer = useCallback(async (sub: PushSubscription) => {
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent,
      }),
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);

    setIsIosBrowserNotInstalled(isIos && !isStandalone);

    const canPush =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      Boolean(vapidPublicKey);

    setPushSupported(canPush);
    if (!canPush) return;

    let cancelled = false;
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const existing = await reg.pushManager.getSubscription();
        if (cancelled) return;
        if (existing) {
          setPushSubscribed(true);
          await syncSubscriptionToServer(existing);
        } else {
          setPushSubscribed(false);
        }
      } catch {
        // Trình duyệt không cho đăng ký SW
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [vapidPublicKey, currentProfile.id, currentProfile.role, syncSubscriptionToServer]);

  const enablePush = useCallback(async () => {
    if (!pushSupported) {
      if (isIosBrowserNotInstalled) {
        showToast({
          type: "info",
          title: "Cài lên màn hình chính iPhone trước",
          description:
            "Bấm nút Chia sẻ (↑) ở Safari → Thêm vào Màn hình chính → Mở App rồi bấm Bật chuông.",
        });
      } else {
        showToast({
          type: "warning",
          title: "Trình duyệt chưa hỗ trợ Web Push",
          description:
            "Hãy mở bằng Chrome (Android/PC) hoặc cài ra màn hình chính trên iPhone iOS 16.4+.",
        });
      }
      return;
    }

    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        showToast({
          type: "warning",
          title: "Bạn chưa cấp quyền Thông báo",
          description:
            "Vui lòng vào Cài đặt trình duyệt / Điện thoại bật lại quyền Thông báo cho trang web này.",
        });
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const keyArray = urlBase64ToUint8Array(vapidPublicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyArray.buffer as ArrayBuffer,
        });
      }

      const json = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          userAgent: navigator.userAgent,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Không lưu được đăng ký chuông báo.");
      }

      setPushSubscribed(true);
      showToast({
        type: "success",
        title: "Đã bật chuông báo cho thiết bị này",
        description:
          "Khi có đơn chuyển tới khâu của bạn, thiết bị sẽ rung và nổ chuông ngay.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không bật được thông báo",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPushBusy(false);
    }
  }, [pushSupported, isIosBrowserNotInstalled, vapidPublicKey, showToast]);

  const disablePush = useCallback(async () => {
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }
      setPushSubscribed(false);
      showToast({
        type: "info",
        title: "Đã tắt thông báo trên thiết bị này",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tắt được thông báo",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPushBusy(false);
    }
  }, [showToast]);

  const testPush = useCallback(async () => {
    setPushTesting(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Không gửi được chuông thử.");
      }
      showToast({
        type: "success",
        title: "Đã gửi thông báo thử",
        description: "Kiểm tra thanh thông báo của điện thoại hoặc máy tính.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Thử chuông thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPushTesting(false);
    }
  }, [showToast]);

  const pushState = useMemo<PushNotificationState>(
    () => ({
      supported: pushSupported,
      isIosBrowserNotInstalled,
      subscribed: pushSubscribed,
      busy: pushBusy,
      testing: pushTesting,
      enable: enablePush,
      disable: disablePush,
      testPush,
    }),
    [
      pushSupported,
      isIosBrowserNotInstalled,
      pushSubscribed,
      pushBusy,
      pushTesting,
      enablePush,
      disablePush,
      testPush,
    ]
  );

  // Realtime subscription với tên kênh duy nhất mỗi lần mount + đồng bộ lại sau mất mạng
  useEffect(() => {
    const channelId = `cvn-flow-rt-${Math.random().toString(36).slice(2, 10)}`;
    let channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const p = payload.new as Profile;
            setProfiles((prev) => {
              const exists = prev.some((x) => x.id === p.id);
              const next = exists
                ? prev.map((x) => (x.id === p.id ? p : x))
                : [...prev, p];
              return [...next].sort((a, b) =>
                a.full_name.localeCompare(b.full_name)
              );
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "production_orders" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const incoming = payload.new as ProductionOrder;
            const prevStatus = orderStatusMapRef.current[incoming.id];
            const isStatusTransition =
              payload.eventType === "INSERT" || prevStatus !== incoming.status;
            orderStatusMapRef.current[incoming.id] = incoming.status;

            setOrders((prev) => {
              const exists = prev.some((o) => o.id === incoming.id);
              if (!exists) return [incoming, ...prev];
              return prev.map((o) => (o.id === incoming.id ? incoming : o));
            });

            if (isStatusTransition) {
              const role = currentProfile.role;
              if (
                role === "ACCOUNTANT" &&
                incoming.status === "PENDING_ACCOUNTANT"
              ) {
                showToast({
                  type: "info",
                  title: `Có lệnh chờ duyệt: ${incoming.order_code}`,
                  description: `${incoming.project_name} (${incoming.planned_sheets} tấm ${incoming.pet_code})`,
                });
              } else if (
                role === "WAREHOUSE" &&
                incoming.status === "PENDING_WAREHOUSE"
              ) {
                showToast({
                  type: "warning",
                  title: `Xuất kho ngay: ${incoming.order_code}`,
                  description: `Kế toán vừa duyệt ${incoming.planned_sheets} tấm ${incoming.pet_code} (${incoming.thickness_mm}mm)`,
                });
              } else if (
                role === "CNC" &&
                incoming.status === "PENDING_CNC" &&
                !incoming.cnc_received_at
              ) {
                showToast({
                  type: "info",
                  title: `Kho đã giao hàng cho CNC: ${incoming.order_code}`,
                  description: `Vui lòng xác nhận nhận ${incoming.planned_sheets} tấm ${incoming.pet_code}`,
                });
              }
            }
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) {
              delete orderStatusMapRef.current[oldId];
              setOrders((prev) => prev.filter((o) => o.id !== oldId));
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "warehouse_inventory" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const item = payload.new as WarehouseInventory;
            setInventory((prev) => {
              const exists = prev.some((i) => i.id === item.id);
              const next = exists
                ? prev.map((i) => (i.id === item.id ? item : i))
                : [...prev, item];
              return [...next].sort(
                (a, b) =>
                  a.pet_code.localeCompare(b.pet_code) ||
                  a.thickness_mm - b.thickness_mm
              );
            });
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setInventory((prev) => prev.filter((i) => i.id !== oldId));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "inventory_transactions" },
        (payload) => {
          const tx = payload.new as InventoryTransaction;
          setTransactions((prev) => {
            if (prev.some((t) => t.id === tx.id)) return prev;
            return [tx, ...prev].slice(0, 300);
          });
        }
      );

    if (canAccessQs) {
      channel = channel
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "qs_projects" },
          (payload) => {
            if (
              payload.eventType === "INSERT" ||
              payload.eventType === "UPDATE"
            ) {
              const p = payload.new as QsProject;
              setQsProjects((prev) => {
                const exists = prev.some((x) => x.id === p.id);
                return exists
                  ? prev.map((x) => (x.id === p.id ? p : x))
                  : [p, ...prev];
              });
            } else if (payload.eventType === "DELETE") {
              const oldId = (payload.old as { id?: string })?.id;
              if (oldId) {
                setQsProjects((prev) => prev.filter((x) => x.id !== oldId));
                setQsBoqItems((prev) =>
                  prev.filter((x) => x.project_id !== oldId)
                );
                setQsPayments((prev) =>
                  prev.filter((x) => x.project_id !== oldId)
                );
              }
            }
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "qs_boq_items" },
          (payload) => {
            if (
              payload.eventType === "INSERT" ||
              payload.eventType === "UPDATE"
            ) {
              const row = payload.new as QsBoqItem;
              setQsBoqItems((prev) => {
                const exists = prev.some((x) => x.id === row.id);
                const next = exists
                  ? prev.map((x) => (x.id === row.id ? row : x))
                  : [...prev, row];
                return [...next].sort((a, b) => a.sort_order - b.sort_order);
              });
            } else if (payload.eventType === "DELETE") {
              const oldId = (payload.old as { id?: string })?.id;
              if (oldId)
                setQsBoqItems((prev) => prev.filter((x) => x.id !== oldId));
            }
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "qs_payments" },
          (payload) => {
            if (
              payload.eventType === "INSERT" ||
              payload.eventType === "UPDATE"
            ) {
              const row = payload.new as QsPayment;
              setQsPayments((prev) => {
                const exists = prev.some((x) => x.id === row.id);
                return exists
                  ? prev.map((x) => (x.id === row.id ? row : x))
                  : [...prev, row];
              });
            } else if (payload.eventType === "DELETE") {
              const oldId = (payload.old as { id?: string })?.id;
              if (oldId)
                setQsPayments((prev) => prev.filter((x) => x.id !== oldId));
            }
          }
        );
    }

    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        setRealtimeStatus("connected");
        if (wasDisconnectedRef.current) {
          wasDisconnectedRef.current = false;
          void refreshAll();
        }
      } else if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        wasDisconnectedRef.current = true;
        setRealtimeStatus("disconnected");
      } else {
        setRealtimeStatus("connecting");
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, currentProfile.role, canAccessQs, showToast, refreshAll]);

  return (
    <WorkspaceContext.Provider
      value={{
        currentProfile,
        profiles,
        profileMap,
        orders,
        inventory,
        transactions,
        qsProjects,
        qsBoqItems,
        qsPayments,
        qsReady,
        loading,
        realtimeStatus,
        refreshAll,
        upsertOrderLocal,
        push: pushState,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace phải được dùng bên trong WorkspaceProvider");
  }
  return ctx;
}
