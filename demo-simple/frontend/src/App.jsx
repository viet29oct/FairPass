import { useCallback, useContext, useState } from "react";
import { ToastCtx } from "./ui.jsx";
import { DEV_ACCOUNTS, CONTRACT_ADDRESS, useWallet } from "./wallet.jsx";
import { errorMessage, short } from "./lib.js";
import Events from "./components/Events.jsx";
import MyTickets from "./components/MyTickets.jsx";
import Market from "./components/Market.jsx";
import Organizer from "./components/Organizer.jsx";

function Toasts({ items }) {
  const color = { success: "border-success/50 text-success", error: "border-danger/50 text-danger", info: "border-primary/50 text-primary" };
  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} className={`rounded-lg border bg-card px-4 py-3 text-sm shadow-lg ${color[t.type]}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ─────────────── Khung ứng dụng ───────────────

const TABS = [
  { id: "events", label: "Sự kiện", el: Events },
  { id: "mine", label: "Vé của tôi", el: MyTickets },
  { id: "market", label: "Chợ bán lại", el: Market },
  { id: "organizer", label: "Ban tổ chức", el: Organizer },
];

function AccountSwitcher() {
  const { address, label, balance, isOwner, selectDevAccount, connectMetaMask } = useWallet();
  const notify = useContext(ToastCtx);

  const onChange = async (e) => {
    const v = e.target.value;
    try {
      if (v === "mm") await connectMetaMask();
      else await selectDevAccount(Number(v));
    } catch (err) {
      notify({ type: "error", text: errorMessage(err) });
    }
  };

  const current = label === "MetaMask" ? "mm" : String(DEV_ACCOUNTS.findIndex((a) => a.label === label));

  return (
    <div className="flex flex-wrap items-center gap-3">
      <select className="input w-auto" value={current} onChange={onChange} aria-label="Chọn ví">
        {DEV_ACCOUNTS.map((a, i) => (
          <option key={a.key} value={i}>{a.label}</option>
        ))}
        <option value="mm">MetaMask…</option>
      </select>
      <div className="text-right text-xs leading-tight">
        <div className="font-mono text-fg">{short(address)} {isOwner && <span className="ml-1 rounded bg-warning/20 px-1.5 text-warning">owner</span>}</div>
        <div className="text-muted-fg">{Number(balance).toFixed(4)} ETH</div>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("events");
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((t) => {
    const id = Math.random();
    setToasts((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 6000);
  }, []);

  const Current = TABS.find((t) => t.id === tab).el;

  return (
    <ToastCtx.Provider value={notify}>
      <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h1 className="text-lg font-bold">
              Fair<span className="text-primary">Pass</span> Lite
            </h1>
            <p className="font-mono text-[11px] text-muted-fg">Contract {short(CONTRACT_ADDRESS)} · Hardhat local</p>
          </div>
          <AccountSwitcher />
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${
                tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-fg hover:text-fg"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        <Current />
      </main>

      <Toasts items={toasts} />
    </ToastCtx.Provider>
  );
}
