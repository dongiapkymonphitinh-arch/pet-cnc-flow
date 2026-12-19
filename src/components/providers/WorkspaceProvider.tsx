"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useToast } from "./ToastProvider";
import type {
  InventoryTransaction,
  ProductionOrder,
  Profile,
  QsBoqItem,
  QsPayment,
  QsProject,
  WarehouseInventory,
} from "@/lib/types";

export type RealtimeStatus = "connecting" | "connected" | "disconnected";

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
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  initialProfile,
  children,
}: {
  initialProfile: Profile;
  children: React.ReactNode;
}) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { showToast } = useToast();

  const [currentProfile] = useState<Profile>(initialProfile);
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

  const profileMap = useMemo(() => {
    const map: Record<string, Profile> = {};
    for (const p of profiles) {
      map[p.id] = p;
    }
    return map;
  }, [profiles]);

  const upsertOrderLocal = useCallback((order: ProductionOrder) => {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === order.id);
      if (idx === -1) return [order, ...prev];
      const next = [...prev];
      next[idx] = order;
      return next;
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        profilesRes,
        ordersRes,
        invRes,
        txRes,
        qsProjRes,
        qsBoqRes,
        qsPayRes,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .order("full_name", { ascending: true }),
        supabase
          .from("production_orders")
          .select("*")
          .order("created_at", { ascending: false }),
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
        supabase
          .from("qs_projects")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase
          .from("qs_boq_items")
          .select("*")
          .order("sort_order", { ascending: true }),
        supabase
          .from("qs_payments")
          .select("*")
          .order("created_at", { ascending: true }),
      ]);

      if (profilesRes.data) setProfiles(profilesRes.data as Profile[]);
      if (ordersRes.data) setOrders(ordersRes.data as ProductionOrder[]);
      if (invRes.data) setInventory(invRes.data as WarehouseInventory[]);
      if (txRes.data) setTransactions(txRes.data as InventoryTransaction[]);

      if (qsProjRes.error) {
        setQsReady(false);
        setQsProjects([]);
        setQsBoqItems([]);
        setQsPayments([]);
      } else {
        setQsReady(true);
        setQsProjects((qsProjRes.data ?? []) as QsProject[]);
        setQsBoqItems((qsBoqRes.data ?? []) as QsBoqItem[]);
        setQsPayments((qsPayRes.data ?? []) as QsPayment[]);
      }
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thể tải dữ liệu xưởng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const channel = supabase
      .channel("pet-cnc-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "production_orders" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const incoming = payload.new as ProductionOrder;
            setOrders((prev) => {
              const exists = prev.some((o) => o.id === incoming.id);
              if (!exists) return [incoming, ...prev];
              return prev.map((o) => (o.id === incoming.id ? incoming : o));
            });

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
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) {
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
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "qs_projects" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const p = payload.new as QsProject;
            setQsProjects((prev) => {
              const exists = prev.some((x) => x.id === p.id);
              return exists ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev];
            });
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setQsProjects((prev) => prev.filter((x) => x.id !== oldId));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "qs_boq_items" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const row = payload.new as QsBoqItem;
            setQsBoqItems((prev) => {
              const exists = prev.some((x) => x.id === row.id);
              return exists
                ? prev.map((x) => (x.id === row.id ? row : x))
                : [...prev, row];
            });
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setQsBoqItems((prev) => prev.filter((x) => x.id !== oldId));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "qs_payments" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const row = payload.new as QsPayment;
            setQsPayments((prev) => {
              const exists = prev.some((x) => x.id === row.id);
              return exists
                ? prev.map((x) => (x.id === row.id ? row : x))
                : [...prev, row];
            });
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setQsPayments((prev) => prev.filter((x) => x.id !== oldId));
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("connected");
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setRealtimeStatus("disconnected");
        } else {
          setRealtimeStatus("connecting");
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, currentProfile.role, showToast]);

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
