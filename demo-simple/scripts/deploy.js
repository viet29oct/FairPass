const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [owner] = await hre.ethers.getSigners();
  const contract = await hre.ethers.deployContract("FairPassLite");
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const { chainId } = await hre.ethers.provider.getNetwork();

  console.log("✅ FairPassLite đã deploy tại:", address);
  console.log("   Ban tổ chức (owner):", owner.address);

  // Ghi địa chỉ + ABI cho frontend
  const artifact = await hre.artifacts.readArtifact("FairPassLite");
  const out = path.join(__dirname, "..", "frontend", "src", "contract.json");
  fs.writeFileSync(out, JSON.stringify({ address, chainId: Number(chainId), abi: artifact.abi }, null, 2));
  console.log("   Đã ghi", path.relative(process.cwd(), out));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
