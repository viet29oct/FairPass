import { useState } from "react";
import { parseEther } from "ethers";
import { CONTRACT_ADDRESS, readProvider, useWallet } from "../wallet.jsx";
import { errorMessage, eth, short, inspectPayload, loadEvents } from "../lib.js";
import { Empty, Stat, useChainData, useTx } from "../ui.jsx";

export default function Organizer() {
  const { isOwner } = useWallet();
  return (
    <section className="space-y-6">
      {!isOwner && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
          Ví hiện tại không phải Ban tổ chức. Bạn vẫn có thể bấm thử — contract sẽ từ chối (kiểm tra quyền on-chain).
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <CheckIn />
        <CreateEvent />
      </div>
      <Revenue />
    </section>
  );
}

// ─────────────── Soát vé ───────────────

function CheckIn() {
  const { contract } = useWallet();
  const { run, busy } = useTx();
  const [text, setText] = useState("");
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);

  const inspect = async (value) => {
    setText(value);
    setInfo(null);
    setErr("");
    setDone(null);
    if (!value.trim()) return;
    try {
      setInfo(await inspectPayload(value));
    } catch (e) {
      setErr(e instanceof SyntaxError ? "Mã không đúng định dạng" : errorMessage(e));
    }
  };

  const submit = async () => {
    const r = await run(`Soát vé #${info.tokenId}`, () => contract.checkIn(info.tokenId, info.deadline, info.signature));
    if (r) {
      setDone(info.tokenId);
      setText(""); // sẵn sàng quét mã tiếp theo
    }
    setInfo(null);
  };

  const ok = info && info.signer === info.owner;
  const expired = info && info.deadline * 1000 < Date.now();

  return (
    <div className="card space-y-3">
      <h2 className="font-semibold">Soát vé tại cổng</h2>
      <p className="text-xs text-muted-fg">Dán mã QR mà khách tạo ở tab “Vé của tôi”. Contract khôi phục địa chỉ ký (ECDSA) và so với chủ NFT.</p>
      <textarea
        className="input h-24 font-mono text-xs"
        placeholder='{"tokenId":1,"deadline":…,"signature":"0x…"}'
        value={text}
        onChange={(e) => inspect(e.target.value)}
      />
      {err && <p className="text-sm text-danger">{err}</p>}
      {info && (
        <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-xs">
          <Row k="Vé" v={`#${info.tokenId} (sự kiện #${info.eventId})`} />
          <Row k="Người ký QR" v={short(info.signer)} />
          <Row k="Chủ NFT hiện tại" v={short(info.owner)} />
          <Row k="Hạn mã" v={new Date(info.deadline * 1000).toLocaleTimeString("vi-VN")} />
          <p className={`pt-1 font-semibold ${ok && !info.used && !expired ? "text-success" : "text-danger"}`}>
            {info.used ? "✗ Vé đã được sử dụng" : !ok ? "✗ Chữ ký không khớp chủ vé — nghi vé giả" : expired ? "✗ Mã đã hết hạn" : "✓ Kiểm tra sơ bộ hợp lệ"}
          </p>
        </div>
      )}
      {done && (
        <div className="rounded-lg border border-success/40 bg-success/10 py-4 text-center text-lg font-bold text-success">
          ✓ MỜI VÀO — vé #{done} đã được ghi nhận on-chain
        </div>
      )}
      <button className="btn-primary w-full" disabled={!info || busy} onClick={submit}>
        Xác nhận soát vé (gửi giao dịch)
      </button>
      <p className="text-[11px] text-muted-fg">Nút vẫn bấm được khi kiểm tra sơ bộ báo lỗi — để thấy contract tự từ chối.</p>
    </div>
  );
}

const Row = ({ k, v }) => (
  <div className="flex justify-between gap-2">
    <span className="text-muted-fg">{k}</span>
    <span className="font-mono">{v}</span>
  </div>
);

// ─────────────── Tạo sự kiện ───────────────

function CreateEvent() {
  const { contract } = useWallet();
  const { run, busy, notify } = useTx();
  const inAWeek = new Date(Date.now() + 7 * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const [f, setF] = useState({ name: "", venue: "", start: inAWeek, price: "0.02", supply: "100", max: "2" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    let price;
    try {
      price = parseEther(f.price);
    } catch {
      return notify({ type: "error", text: "Giá vé không hợp lệ" });
    }
    const start = Math.floor(new Date(f.start).getTime() / 1000);
    run("Tạo sự kiện", () => contract.createEvent(f.name, f.venue, start, price, Number(f.supply), Number(f.max))).then(
      (r) => r && setF({ ...f, name: "", venue: "" })
    );
  };

  return (
    <form className="card space-y-3" onSubmit={submit}>
      <h2 className="font-semibold">Tạo sự kiện mới</h2>
      <Field id="name" label="Tên sự kiện" value={f.name} onChange={set("name")} required />
      <Field id="venue" label="Địa điểm" value={f.venue} onChange={set("venue")} />
      <Field id="start" label="Thời gian bắt đầu" type="datetime-local" value={f.start} onChange={set("start")} />
      <div className="grid grid-cols-3 gap-3">
        <Field id="price" label="Giá (ETH)" value={f.price} onChange={set("price")} />
        <Field id="supply" label="Số vé" type="number" min="1" value={f.supply} onChange={set("supply")} />
        <Field id="max" label="Tối đa / ví" type="number" min="1" value={f.max} onChange={set("max")} />
      </div>
      <button className="btn-primary w-full" disabled={busy}>Tạo sự kiện</button>
    </form>
  );
}

function Field({ id, label, ...props }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" {...props} />
    </div>
  );
}

// ─────────────── Doanh thu ───────────────

function Revenue() {
  const { contract } = useWallet();
  const { run, busy } = useTx();
  const { data } = useChainData(async () => {
    const [events, balance] = await Promise.all([loadEvents(), readProvider.getBalance(CONTRACT_ADDRESS)]);
    return { events, balance };
  }, { events: [], balance: 0n });

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Doanh thu bán vé sơ cấp</h2>
          <p className="text-xs text-muted-fg">Tiền mua vé nằm trong contract cho tới khi Ban tổ chức rút. Tiền bán lại chuyển thẳng cho người bán.</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xl font-bold text-primary">{eth(data.balance)}</span>
          <button className="btn-primary" disabled={busy || data.balance === 0n} onClick={() => run("Rút doanh thu", () => contract.withdraw())}>
            Rút tiền
          </button>
        </div>
      </div>
      {!data.events.length ? (
        <Empty>Chưa có sự kiện.</Empty>
      ) : (
        <div className="divide-y divide-border">
          {data.events.map((e) => (
            <div key={e.id} className="grid grid-cols-2 gap-3 py-2 text-sm sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1 font-medium">#{e.id} {e.name}</div>
              <Stat label="Giá" value={eth(e.price)} />
              <Stat label="Đã bán" value={`${e.sold}/${e.supply}`} />
              <Stat label="Thu" value={eth(e.price * BigInt(e.sold))} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
