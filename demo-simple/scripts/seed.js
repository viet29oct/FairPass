const hre = require("hardhat");
const { address } = require("../frontend/src/contract.json");

const DAY = 24 * 60 * 60;

async function main() {
  const { ethers } = hre;
  const [owner, buyerA] = await ethers.getSigners();
  const c = await ethers.getContractAt("FairPassLite", address);
  const now = (await ethers.provider.getBlock("latest")).timestamp;

  await (await c.createEvent("Đêm nhạc FairPass 2026", "Nhà hát Lớn Hà Nội", now + 14 * DAY, ethers.parseEther("0.05"), 50, 2)).wait();
  await (await c.createEvent("Hội thảo Blockchain Việt Nam", "ĐH Bách Khoa Hà Nội", now + 30 * DAY, ethers.parseEther("0.01"), 30, 1)).wait();
  console.log("🎪 Đã tạo 2 sự kiện");

  await (await c.connect(buyerA).buyTicket(1, { value: ethers.parseEther("0.05") })).wait();
  console.log("🎟️  Khách A đã mua vé #1 của sự kiện 1");
  console.log("   Owner :", owner.address);
  console.log("   Khách A:", buyerA.address);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
