import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatEther, isAddress, parseEther } from "ethers";
import { readContract, useWallet } from "../wallet.jsx";
import { createCheckInPayload, errorMessage, eth, date, loadEvents, loadTickets } from "../lib.js";
import { Empty, useChainData, useTx } from "../ui.jsx";

export default function MyTickets() {
  const { address } = useWallet();
  const { data } = useChainData(async () => {
    const [events, tickets] = await Promise.all([loadEvents(), loadTickets()]);
    return { events, tickets: tickets.filter((t) => t.owner === address) };
  }, { events: [], tickets: [] });

  if (!data.tickets.length) return <Empty>Ví này chưa có vé nào. Mua ở tab “Sự kiện” hoặc “Chợ bán lại”.</Empty>;

  return (
    <section className="grid gap-4 md:grid-cols-2">
      {data.tickets.map((t) => (
        <TicketCard key={t.id} ticket={t} event={data.events.find((e) => e.id === t.eventId)} />
      ))}
    </section>
  );
}

function TicketCard({ ticket: t, event: e }) {
  const { contract, signer, address } = useWallet();
  const { run, busy, notify } = useTx();
  const cap = (t.pricePaid * 110n) / 100n;
  const [price, setPrice] = useState(formatEther(cap));
  const [panel, setPanel] = useState(""); // "", "qr", "sell", "transfer", "meta"
  const [qr, setQr] = useState(null);
  const [to, setTo] = useState("");
  const [meta, setMeta] = useState(null);

  const status = t.used ? ["Đã soát vé", "text-muted-fg bg-muted"] : t.listed ? ["Đang rao bán", "text-warning bg-warning/15"] : ["Hợp lệ", "text-success bg-success/15"];

  const makeQr = async () => {
    try {
      const payload = await createCheckInPayload(signer, t.id);
      setQr({ payload, deadline: JSON.parse(payload).deadline });
      setPanel("qr");
    } catch (err) {
      notify({ type: "error", text: errorMessage(err) });
    }
  };

  const showMeta = async () => {
    const uri = await readContract.tokenURI(t.id);
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.split(",")[1]), (c) => c.charCodeAt(0))));
    setMeta({ uri, json });
    setPanel("meta");
  };

  const sell = () => {
    let wei;
    try {
      wei = parseEther(price || "0");
    } catch {
      return notify({ type: "error", text: "Giá không hợp lệ" });
    }
    // Cố ý KHÔNG chặn ở giao diện: để contract tự từ chối khi vượt giá trần (demo on-chain enforcement)
    run(`Rao bán vé #${t.id}`, () => contract.listForResale(t.id, wei)).then((r) => r && setPanel(""));
  };

  return (
    <article className="card space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-mono text-xs text-muted-fg">NFT #{t.id}</div>
          <h3 className="font-semibold">{e?.name}</h3>
          <p className="text-xs text-muted-fg">{e?.venue} · {e && date(e.startTime)}</p>
          <p className="mt-1 text-xs text-muted-fg">
            Giá gốc {eth(t.pricePaid)} {t.listed && <>· đang rao {eth(t.listPrice)}</>}
          </p>
        </div>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${status[1]}`}>{status[0]}</span>
      </div>

      {!t.used && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy} onClick={makeQr}>Tạo QR soát vé</button>
          {t.listed ? (
            <button className="btn-danger" disabled={busy} onClick={() => run(`Huỷ rao vé #${t.id}`, () => contract.cancelListing(t.id))}>
              Huỷ rao bán
            </button>
          ) : (
            <button className="btn-ghost" onClick={() => setPanel(panel === "sell" ? "" : "sell")}>Bán lại</button>
          )}
          <button className="btn-ghost" onClick={() => setPanel(panel === "transfer" ? "" : "transfer")}>Chuyển cho bạn</button>
        </div>
      )}
      <button className="text-xs text-primary hover:underline" onClick={panel === "meta" ? () => setPanel("") : showMeta}>
        {panel === "meta" ? "Ẩn metadata" : "Xem metadata NFT (tokenURI)"}
      </button>

      {panel === "qr" && qr && <QrPanel qr={qr} onClose={() => setPanel("")} />}

      {panel === "sell" && (
        <div className="space-y-2 rounded-lg bg-muted/60 p-3">
          <label className="label" htmlFor={`price-${t.id}`}>Giá bán (ETH) — giá trần {eth(cap)}</label>
          <div className="flex gap-2">
            <input id={`price-${t.id}`} className="input" value={price} onChange={(ev) => setPrice(ev.target.value)} />
            <button className="btn-primary" disabled={busy} onClick={sell}>Rao bán</button>
          </div>
          <p className="text-xs text-muted-fg">Thử nhập giá cao hơn giá trần để thấy contract từ chối.</p>
        </div>
      )}

      {panel === "transfer" && (
        <div className="space-y-2 rounded-lg bg-muted/60 p-3">
          <label className="label" htmlFor={`to-${t.id}`}>Địa chỉ nhận (transferFrom trực tiếp, ngoài chợ)</label>
          <div className="flex gap-2">
            <input id={`to-${t.id}`} className="input font-mono" placeholder="0x…" value={to} onChange={(ev) => setTo(ev.target.value)} />
            <button
              className="btn-ghost"
              disabled={busy}
              onClick={() =>
                isAddress(to)
                  ? run(`Chuyển vé #${t.id}`, () => contract.transferFrom(address, to, t.id))
                  : notify({ type: "error", text: "Địa chỉ ví không hợp lệ" })
              }
            >
              Chuyển
            </button>
          </div>
          <p className="text-xs text-muted-fg">Contract chặn mọi chuyển nhượng tự do để không ai lách được giá trần.</p>
        </div>
      )}

      {panel === "meta" && meta && (
        <pre className="max-h-56 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[11px] text-muted-fg">
          {JSON.stringify(meta.json, null, 2)}
        </pre>
      )}
    </article>
  );
}

function QrPanel({ qr, onClose }) {
  const { notify } = useTx();
  const [left, setLeft] = useState(qr.deadline - Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setLeft(qr.deadline - Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [qr.deadline]);

  const copy = async () => {
    await navigator.clipboard.writeText(qr.payload);
    notify({ type: "success", text: "Đã sao chép mã QR — dán vào tab Ban tổ chức để soát vé" });
  };

  return (
    <div className="space-y-3 rounded-lg bg-muted/60 p-3 text-center">
      <div className="mx-auto w-fit rounded-lg bg-white p-3">
        <QRCodeSVG value={qr.payload} size={180} />
      </div>
      <p className={`text-sm ${left > 0 ? "text-muted-fg" : "text-danger"}`}>
        {left > 0 ? `Hết hạn sau ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Mã đã hết hạn"}
      </p>
      <p className="text-xs text-muted-fg">QR chứa chữ ký EIP-712 của bạn (tokenId + hạn dùng). Không cần gửi giao dịch, không tốn gas.</p>
      <div className="flex justify-center gap-2">
        <button className="btn-ghost" onClick={copy}>Sao chép mã</button>
        <button className="btn-ghost" onClick={onClose}>Đóng</button>
      </div>
    </div>
  );
}
