import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { BrowserProvider, Contract, JsonRpcProvider, Wallet, formatEther } from "ethers";
import deployment from "./contract.json";

export const RPC_URL = "http://127.0.0.1:8545";
export const CONTRACT_ADDRESS = deployment.address;
export const ABI = deployment.abi;

/** Provider chỉ đọc — đọc dữ liệu thẳng từ blockchain, không cần backend */
export const readProvider = new JsonRpcProvider(RPC_URL, deployment.chainId, { staticNetwork: true, pollingInterval: 2000 });
export const readContract = new Contract(CONTRACT_ADDRESS, ABI, readProvider);

/**
 * Ví demo = các tài khoản mặc định của `npx hardhat node` (khóa công khai, CHỈ dùng local).
 * Giúp đổi vai trò tức thì khi demo mà không cần cài MetaMask.
 */
export const DEV_ACCOUNTS = [
  { label: "Ban tổ chức (#0)", key: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" },
  { label: "Khách A (#1)", key: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" },
  { label: "Khách B (#2)", key: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" },
  { label: "Khách C (#3)", key: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6" },
];

const WalletCtx = createContext(null);

export function WalletProvider({ children }) {
  const [signer, setSigner] = useState(null);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState("");
  const [balance, setBalance] = useState(0n);
  const [version, setVersion] = useState(0); // tăng lên → mọi màn hình đọc lại dữ liệu

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const selectDevAccount = useCallback(async (index) => {
    const acc = DEV_ACCOUNTS[index];
    const w = new Wallet(acc.key, readProvider);
    setSigner(w);
    setAddress(w.address);
    setLabel(acc.label);
  }, []);

  const connectMetaMask = useCallback(async () => {
    if (!window.ethereum) throw new Error("Chưa cài MetaMask");
    const hex = "0x" + deployment.chainId.toString(16);
    try {
      await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    } catch {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: hex, chainName: "Hardhat Local", rpcUrls: [RPC_URL], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 } }],
      });
    }
    const provider = new BrowserProvider(window.ethereum);
    const s = await provider.getSigner();
    setSigner(s);
    setAddress(await s.getAddress());
    setLabel("MetaMask");
  }, []);

  // Mặc định đăng nhập bằng ví Ban tổ chức để demo ngay
  useEffect(() => {
    selectDevAccount(0);
    readContract.owner().then(setOwner).catch(() => setOwner(""));
  }, [selectDevAccount]);

  // Tự làm mới khi có block mới (giao dịch từ tab/ví khác)
  useEffect(() => {
    const onBlock = () => refresh();
    readProvider.on("block", onBlock);
    return () => readProvider.off("block", onBlock);
  }, [refresh]);

  useEffect(() => {
    if (address) readProvider.getBalance(address).then(setBalance).catch(() => {});
  }, [address, version]);

  const value = useMemo(
    () => ({
      signer,
      address,
      label,
      balance: formatEther(balance),
      isOwner: !!owner && owner.toLowerCase() === address.toLowerCase(),
      contract: signer ? new Contract(CONTRACT_ADDRESS, ABI, signer) : null,
      version,
      refresh,
      selectDevAccount,
      connectMetaMask,
    }),
    [signer, address, label, balance, owner, version, refresh, selectDevAccount, connectMetaMask]
  );

  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}

export const useWallet = () => useContext(WalletCtx);
