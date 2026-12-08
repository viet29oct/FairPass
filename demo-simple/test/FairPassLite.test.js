const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const DAY = 24 * 60 * 60;
const PRICE = ethers.parseEther("0.1");

describe("FairPassLite", function () {
  async function deployFixture() {
    const [owner, alice, bob, carol] = await ethers.getSigners();
    const nft = await ethers.deployContract("FairPassLite");
    const start = (await time.latest()) + 7 * DAY;
    await nft.createEvent("Concert", "Hà Nội", start, PRICE, 3, 2);
    return { nft, owner, alice, bob, carol, start };
  }

  async function boughtFixture() {
    const base = await deployFixture();
    await base.nft.connect(base.alice).buyTicket(1, { value: PRICE });
    return { ...base, tokenId: 1n };
  }

  async function signCheckIn(nft, signer, tokenId, deadline) {
    const { chainId } = await ethers.provider.getNetwork();
    const domain = { name: "FairPassLite", version: "1", chainId, verifyingContract: await nft.getAddress() };
    const types = { CheckIn: [{ name: "tokenId", type: "uint256" }, { name: "deadline", type: "uint256" }] };
    return signer.signTypedData(domain, types, { tokenId, deadline });
  }

  // ─────────────── 1. Tạo sự kiện ───────────────
  describe("Tạo sự kiện", function () {
    it("owner tạo được sự kiện, lưu đúng thông tin", async function () {
      const { nft } = await loadFixture(deployFixture);
      const e = await nft.getEventInfo(1);
      expect(e.name).to.equal("Concert");
      expect(e.price).to.equal(PRICE);
      expect(e.supply).to.equal(3);
      expect(await nft.totalEvents()).to.equal(1);
    });

    it("người khác không tạo được sự kiện", async function () {
      const { nft, alice, start } = await loadFixture(deployFixture);
      await expect(nft.connect(alice).createEvent("X", "Y", start, PRICE, 1, 1))
        .to.be.revertedWithCustomError(nft, "OwnableUnauthorizedAccount");
    });

    it("từ chối dữ liệu sai (thời gian quá khứ, supply = 0)", async function () {
      const { nft, start } = await loadFixture(deployFixture);
      await expect(nft.createEvent("X", "Y", 1, PRICE, 1, 1)).to.be.revertedWithCustomError(nft, "InvalidEventData");
      await expect(nft.createEvent("X", "Y", start, PRICE, 0, 1)).to.be.revertedWithCustomError(nft, "InvalidEventData");
    });
  });

  // ─────────────── 2. Mua vé ───────────────
  describe("Mua vé", function () {
    it("mint NFT cho người mua, tiền nằm trong contract", async function () {
      const { nft, alice } = await loadFixture(deployFixture);
      await expect(nft.connect(alice).buyTicket(1, { value: PRICE }))
        .to.emit(nft, "TicketPurchased").withArgs(1, 1, alice.address, PRICE);
      expect(await nft.ownerOf(1)).to.equal(alice.address);
      expect(await ethers.provider.getBalance(await nft.getAddress())).to.equal(PRICE);
    });

    it("sai số tiền → revert", async function () {
      const { nft, alice } = await loadFixture(deployFixture);
      await expect(nft.connect(alice).buyTicket(1, { value: PRICE - 1n }))
        .to.be.revertedWithCustomError(nft, "IncorrectPayment");
    });

    it("chống đầu cơ: vượt giới hạn vé/ví → revert", async function () {
      const { nft, alice } = await loadFixture(deployFixture);
      await nft.connect(alice).buyTicket(1, { value: PRICE });
      await nft.connect(alice).buyTicket(1, { value: PRICE });
      await expect(nft.connect(alice).buyTicket(1, { value: PRICE }))
        .to.be.revertedWithCustomError(nft, "WalletLimitExceeded");
    });

    it("hết vé → revert SoldOut", async function () {
      const { nft, alice, bob, carol } = await loadFixture(deployFixture);
      await nft.connect(alice).buyTicket(1, { value: PRICE });
      await nft.connect(alice).buyTicket(1, { value: PRICE });
      await nft.connect(bob).buyTicket(1, { value: PRICE });
      await expect(nft.connect(carol).buyTicket(1, { value: PRICE })).to.be.revertedWithCustomError(nft, "SoldOut");
    });

    it("sự kiện đã bắt đầu → không bán nữa", async function () {
      const { nft, alice, start } = await loadFixture(deployFixture);
      await time.increaseTo(start);
      await expect(nft.connect(alice).buyTicket(1, { value: PRICE }))
        .to.be.revertedWithCustomError(nft, "EventAlreadyStarted");
    });

    it("owner rút được doanh thu", async function () {
      const { nft, owner } = await loadFixture(boughtFixture);
      await expect(nft.withdraw()).to.changeEtherBalances([owner, nft], [PRICE, -PRICE]);
      await expect(nft.withdraw()).to.be.revertedWithCustomError(nft, "NothingToWithdraw");
    });

    it("tokenURI là JSON base64 sinh on-chain", async function () {
      const { nft } = await loadFixture(boughtFixture);
      const uri = await nft.tokenURI(1);
      expect(uri.startsWith("data:application/json;base64,")).to.be.true;
      const json = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
      expect(json.name).to.equal("Concert #1");
    });
  });

  // ─────────────── 3. Chặn chuyển nhượng & chợ bán lại ───────────────
  describe("Chống đầu cơ khi bán lại", function () {
    it("chặn transferFrom / approve / setApprovalForAll", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      await expect(nft.connect(alice).transferFrom(alice.address, bob.address, 1))
        .to.be.revertedWithCustomError(nft, "TransfersDisabled");
      await expect(nft.connect(alice).approve(bob.address, 1)).to.be.revertedWithCustomError(nft, "TransfersDisabled");
      await expect(nft.connect(alice).setApprovalForAll(bob.address, true))
        .to.be.revertedWithCustomError(nft, "TransfersDisabled");
    });

    it("giá rao vượt 110% → revert", async function () {
      const { nft, alice } = await loadFixture(boughtFixture);
      const cap = await nft.maxResalePrice(1);
      expect(cap).to.equal((PRICE * 110n) / 100n);
      await expect(nft.connect(alice).listForResale(1, cap + 1n)).to.be.revertedWithCustomError(nft, "PriceExceedsCap");
    });

    it("chỉ chủ vé được rao bán", async function () {
      const { nft, bob } = await loadFixture(boughtFixture);
      await expect(nft.connect(bob).listForResale(1, PRICE)).to.be.revertedWithCustomError(nft, "NotTicketOwner");
    });

    it("mua lại: NFT đổi chủ, tiền chuyển thẳng cho người bán", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      const cap = await nft.maxResalePrice(1);
      await nft.connect(alice).listForResale(1, cap);
      await expect(nft.connect(bob).buyResale(1, { value: cap }))
        .to.changeEtherBalances([alice, bob], [cap, -cap]);
      expect(await nft.ownerOf(1)).to.equal(bob.address);
      expect((await nft.listings(1)).seller).to.equal(ethers.ZeroAddress);
      expect(await nft.ownedPerEvent(1, alice.address)).to.equal(0);
      expect(await nft.ownedPerEvent(1, bob.address)).to.equal(1);
    });

    it("không tự mua vé của mình; huỷ rao thì không mua được", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      await nft.connect(alice).listForResale(1, PRICE);
      await expect(nft.connect(alice).buyResale(1, { value: PRICE }))
        .to.be.revertedWithCustomError(nft, "CannotBuyOwnTicket");
      await nft.connect(alice).cancelListing(1);
      await expect(nft.connect(bob).buyResale(1, { value: PRICE })).to.be.revertedWithCustomError(nft, "NotListed");
    });

    it("người mua lại cũng bị giới hạn vé/ví", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      await nft.connect(bob).buyTicket(1, { value: PRICE });
      await nft.connect(bob).buyTicket(1, { value: PRICE });
      await nft.connect(alice).listForResale(1, PRICE);
      await expect(nft.connect(bob).buyResale(1, { value: PRICE }))
        .to.be.revertedWithCustomError(nft, "WalletLimitExceeded");
    });
  });

  // ─────────────── 4. Soát vé EIP-712 ───────────────
  describe("Soát vé bằng chữ ký EIP-712", function () {
    it("chữ ký hợp lệ của chủ vé → check-in thành công", async function () {
      const { nft, alice } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      const sig = await signCheckIn(nft, alice, 1, deadline);
      await expect(nft.checkIn(1, deadline, sig)).to.emit(nft, "TicketCheckedIn").withArgs(1, alice.address);
      expect((await nft.getTicket(1)).used).to.be.true;
    });

    it("dùng lại QR lần 2 → TicketAlreadyUsed", async function () {
      const { nft, alice } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      const sig = await signCheckIn(nft, alice, 1, deadline);
      await nft.checkIn(1, deadline, sig);
      await expect(nft.checkIn(1, deadline, sig)).to.be.revertedWithCustomError(nft, "TicketAlreadyUsed");
    });

    it("chữ ký của người không giữ vé (vé giả) → InvalidSignature", async function () {
      const { nft, bob } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      const sig = await signCheckIn(nft, bob, 1, deadline);
      await expect(nft.checkIn(1, deadline, sig)).to.be.revertedWithCustomError(nft, "InvalidSignature");
    });

    it("người bán vé rồi thì QR cũ của họ vô hiệu", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      const oldSig = await signCheckIn(nft, alice, 1, deadline);
      await nft.connect(alice).listForResale(1, PRICE);
      await nft.connect(bob).buyResale(1, { value: PRICE });
      await expect(nft.checkIn(1, deadline, oldSig)).to.be.revertedWithCustomError(nft, "InvalidSignature");
    });

    it("QR hết hạn hoặc hạn quá 10 phút → revert", async function () {
      const { nft, alice } = await loadFixture(boughtFixture);
      const now = await time.latest();
      const sigOld = await signCheckIn(nft, alice, 1, now + 60);
      await time.increase(120);
      await expect(nft.checkIn(1, now + 60, sigOld)).to.be.revertedWithCustomError(nft, "QRExpired");
      const far = (await time.latest()) + 3600;
      const sigFar = await signCheckIn(nft, alice, 1, far);
      await expect(nft.checkIn(1, far, sigFar)).to.be.revertedWithCustomError(nft, "QRDeadlineTooFar");
    });

    it("chỉ ban tổ chức được soát vé", async function () {
      const { nft, alice, bob } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      const sig = await signCheckIn(nft, alice, 1, deadline);
      await expect(nft.connect(bob).checkIn(1, deadline, sig))
        .to.be.revertedWithCustomError(nft, "OwnableUnauthorizedAccount");
    });

    it("vé đã soát thì không rao bán được", async function () {
      const { nft, alice } = await loadFixture(boughtFixture);
      const deadline = (await time.latest()) + 300;
      await nft.checkIn(1, deadline, await signCheckIn(nft, alice, 1, deadline));
      await expect(nft.connect(alice).listForResale(1, PRICE)).to.be.revertedWithCustomError(nft, "TicketAlreadyUsed");
    });
  });
});
