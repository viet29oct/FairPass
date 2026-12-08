import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useWallet } from "./wallet.jsx";
import { errorMessage, short } from "./lib.js";

// ─────────────── Thông báo + helper gửi giao dịch ───────────────

export const ToastCtx = createContext(null);

/** Gửi giao dịch, hiện trạng thái, tự làm mới dữ liệu khi xong */
export function useTx() {
  const notify = useContext(ToastCtx);
  const { refresh } = useWallet();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (label, fn) => {
      setBusy(true);
      try {
        const tx = await fn();
        notify({ type: "info", text: `${label}: đang chờ xác nhận… (${short(tx.hash)})` });
        const receipt = await tx.wait();
        notify({ type: "success", text: `${label}: thành công ở block #${receipt.blockNumber}` });
        refresh();
        return receipt;
      } catch (err) {
        notify({ type: "error", text: `${label} thất bại — ${errorMessage(err)}` });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [notify, refresh]
  );
  return { run, busy, notify };
}

export function Empty({ children }) {
  return <div className="card text-center text-sm text-muted-fg">{children}</div>;
}

export function Stat({ label, value }) {
  return (
    <div>
      <div className="text-xs text-muted-fg">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}

/** Đọc dữ liệu từ blockchain, tự đọc lại khi có block mới / đổi ví */
export function useChainData(loader, initial) {
  const { version, address } = useWallet();
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    loader()
      .then((d) => alive && (setData(d), setError("")))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, address]);
  return { data, error };
}
