import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GameplayTabletop } from "@/components/GameplayTabletop";
import { makePlayers, makeRoom, makeSecret } from "@/test/fixtures";
import { playTactileSound, speakThaiAnnouncement, vibrate } from "@/lib/sound";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCK_QR"),
  },
}));

vi.mock("@/lib/sound", () => ({
  getThaiVoiceStatus: vi.fn().mockReturnValue({
    supported: true,
    available: true,
    voiceName: "Google ไทย",
  }),
  playTactileSound: vi.fn(),
  speakThaiAnnouncement: vi.fn(),
  subscribeThaiVoices: vi.fn().mockReturnValue(() => {}),
  unlockAudio: vi.fn(),
  vibrate: vi.fn(),
}));

describe("GameplayTabletop UX/UI — Insider Black 1:1 Flow Across All Phases", () => {
  const baseProps = {
    currentPlayerId: "p1",
    secret: makeSecret({ role: "master", word: "หมูกระทะ" }),
    remainingSec: 240,
    nowMs: 1_700_000_010_000,
    isMaster: true,
    isHost: true,
    busyAction: false,
    soundEnabled: true,
    voiceEnabled: true,
    hapticsEnabled: true,
    tableAudioOnly: false,
    trainingEnabled: false,
    pickingGuesser: false,
    depressedKey: null,
    privateMemos: {},
    timerAlertPulse: false,
    error: null,
    onToggleSound: vi.fn(),
    onToggleVoice: vi.fn(),
    onToggleHaptics: vi.fn(),
    onToggleTableAudio: vi.fn(),
    onToggleTraining: vi.fn(),
    onDisableTraining: vi.fn(),
    onCycleMemo: vi.fn(),
    onSetPickingGuesser: vi.fn(),
    onAction: vi.fn(),
    onLeaveGame: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Role Reveal Phase", () => {
    it("prevents confirming ready before peeking role card and shows feedback toast", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({ status: "roleReveal", players: makePlayers(4), masterId: "p1" });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);
      await user.click(screen.getByRole("button", { name: /จำได้แล้ว • พร้อม!/i }));

      expect(onAction).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent(/กรุณากดค้างเพื่อดูบทบาท/i);
    });

    it("guards Hold-to-Peek while secret is still loading so COMMONER never flashes", () => {
      const room = makeRoom({ status: "roleReveal", players: makePlayers(4), masterId: "p2" });
      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p1"
          isMaster={false}
          secret={null}
        />
      );

      const card = screen.getByRole("button", { name: "กำลังโหลดบทบาทของคุณ" });
      fireEvent.pointerDown(card);
      expect(screen.queryByText(/COMMONER • ชาวบ้าน/i)).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent(/กำลังโหลดบทบาท/i);
    });

    it("reveals role on hold, hides on release/pointerCancel, and supports Tap-to-Peek 3s mode", () => {
      vi.useFakeTimers();
      const room = makeRoom({ status: "roleReveal", players: makePlayers(4), masterId: "p2" });
      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p1"
          isMaster={false}
          secret={makeSecret({ role: "insider", word: "ส้มตำ" })}
        />
      );

      const card = screen.getByRole("button", { name: "กดค้างเพื่อเปิดดูบทบาท" });
      fireEvent.pointerDown(card);
      expect(screen.getByText(/INSIDER • ตัวเนียน/i)).toBeInTheDocument();
      expect(screen.getByText("ส้มตำ")).toBeInTheDocument();

      fireEvent.pointerUp(card);
      expect(screen.queryByText("ส้มตำ")).toBeNull();

      fireEvent.click(card);
      expect(screen.getByText("ส้มตำ")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(3100);
      });
      expect(screen.queryByText("ส้มตำ")).toBeNull();
      vi.useRealTimers();
    });

    it("shows unready player names and Master skip word button in roleReveal", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "roleReveal",
        players: makePlayers(4),
        masterId: "p1",
        roleReadyIds: ["p1"],
        skipUsed: false,
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);
      expect(screen.getByText(/พร้อมแล้ว 1\/4/i)).toBeInTheDocument();
      expect(screen.getByText(/ยังไม่พร้อม: ต้น, ก้อง, แพรว/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /เปลี่ยนคำลับ/i }));
      expect(onAction).toHaveBeenCalledWith("skip_word");
    });
  });

  describe("Phase 1 — Live Questioning", () => {
    it("removes Yes/No/Maybe stamps & skip word in Phase 1 and gives Master only the single word-found button", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const onSetPickingGuesser = vi.fn();
      const room = makeRoom({ status: "phase1", players: makePlayers(4), masterId: "p1" });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          onAction={onAction}
          onSetPickingGuesser={onSetPickingGuesser}
        />
      );

      expect(screen.queryByRole("button", { name: /เปลี่ยนคำลับ/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /ใช่ \(YES\)/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /ไม่ใช่ \(NO\)/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /ไม่รู้/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /ทายถูกแล้ว!/i }));
      expect(onSetPickingGuesser).toHaveBeenCalledWith(true);

      rerender(
        <GameplayTabletop
          {...baseProps}
          room={room}
          pickingGuesser={true}
          onAction={onAction}
          onSetPickingGuesser={onSetPickingGuesser}
        />
      );
      await user.click(screen.getByRole("button", { name: /ต้น/i }));
      expect(onAction).toHaveBeenCalledWith("word_found", { guesserId: "p2" });
    });

    it("alerts Insider when Master skips word", () => {
      const roomV1 = makeRoom({ status: "roleReveal", players: makePlayers(4), masterId: "p1", wordVersion: 1 });
      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={roomV1}
          currentPlayerId="p2"
          isMaster={false}
          secret={makeSecret({ role: "insider", word: "กาแฟ", wordVersion: 1 })}
        />
      );

      const roomV2 = { ...roomV1, wordVersion: 2 };
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={roomV2}
          currentPlayerId="p2"
          isMaster={false}
          secret={makeSecret({ role: "insider", word: "ชาไทย", wordVersion: 2 })}
        />
      );

      expect(screen.getByRole("alert")).toHaveTextContent(/Master เปลี่ยนคำลับใหม่แล้ว/i);
    });

    it("locks secret word card for Commoner and allows requesting to ask", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({ status: "phase1", players: makePlayers(4), masterId: "p1" });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          secret={makeSecret({ role: "commoner", word: null })}
          onAction={onAction}
        />
      );

      await user.click(screen.getByRole("button", { name: "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน" }));
      expect(screen.getByRole("status")).toHaveTextContent(/ถูกล็อกสำหรับชาวบ้าน/i);

      await user.click(screen.getByRole("button", { name: /ขอจังหวะถาม/i }));
      expect(onAction).toHaveBeenCalledWith("ping_hand");
    });

    it("hides Phase 1 word card by default for Master/Insider and supports Hold-to-Peek, Tap-to-Peek 3s, and visibilitychange auto-hide", () => {
      vi.useFakeTimers();
      const room = makeRoom({ status: "phase1", players: makePlayers(4), masterId: "p1" });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          secret={makeSecret({ role: "insider", word: "หมูกระทะ" })}
        />
      );

      // Hidden by default with neutral stealth face
      expect(screen.queryByText("หมูกระทะ")).toBeNull();
      const card = screen.getByRole("button", { name: "กดค้างหรือแตะเพื่อแอบดูคำลับ" });

      // Hold-to-Peek
      fireEvent.pointerDown(card);
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      fireEvent.pointerUp(card);
      expect(screen.queryByText("หมูกระทะ")).toBeNull();

      // Tap-to-Peek 3s auto-hide
      fireEvent.click(card);
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(3100);
      });
      expect(screen.queryByText("หมูกระทะ")).toBeNull();

      // PC click-to-open and click-again-to-close (including pointerDown/Up before click)
      fireEvent.pointerDown(card);
      fireEvent.pointerUp(card);
      fireEvent.click(card);
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();

      fireEvent.pointerDown(card);
      fireEvent.pointerUp(card);
      fireEvent.click(card);
      expect(screen.queryByText("หมูกระทะ")).toBeNull();

      // Long hold (>=250ms) + release + trailing click must close immediately
      fireEvent.pointerDown(card);
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(400);
      });
      fireEvent.pointerUp(card);
      fireEvent.click(card);
      expect(screen.queryByText("หมูกระทะ")).toBeNull();

      // visibilitychange auto-hide
      fireEvent.click(card);
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(screen.queryByText("หมูกระทะ")).toBeNull();
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });

      vi.useRealTimers();
    });
  });

  describe("Phase 2 — Interrogation", () => {
    it("gives Master extend time (+30s/+1m), pause, and open vote controls", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "phase2",
        players: makePlayers(4),
        masterId: "p1",
        phase2DurationSec: 180,
      });

      render(<GameplayTabletop {...baseProps} room={room} remainingSec={0} onAction={onAction} />);
      await user.click(screen.getByRole("button", { name: "+30วิ" }));
      expect(onAction).toHaveBeenCalledWith("extend_phase2", { seconds: 30 });

      await user.click(screen.getByRole("button", { name: "+1 นาที" }));
      expect(onAction).toHaveBeenCalledWith("extend_phase2", { seconds: 60 });

      await user.click(screen.getByRole("button", { name: /พักเวลา/i }));
      expect(onAction).toHaveBeenCalledWith("toggle_phase2_pause");

      await user.click(screen.getByRole("button", { name: /เปิดโหวตจับ INSIDER/i }));
      expect(onAction).toHaveBeenCalledWith("start_vote");
    });

    it("lets non-Master toggle ready_vote without Master controls", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({ status: "phase2", players: makePlayers(4), masterId: "p1" });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          isHost={true}
          onAction={onAction}
        />
      );

      expect(screen.queryByRole("button", { name: /เปิดโหวตจับ INSIDER/i })).toBeNull();
      expect(screen.queryByRole("button", { name: "+30วิ" })).toBeNull();

      await user.click(screen.getByRole("button", { name: /พร้อมโหวตแล้ว/i }));
      expect(onAction).toHaveBeenCalledWith("toggle_ready_vote");
    });
  });

  describe("Vote & 3-Step Verdict (+ Instant Tie Announcement)", () => {
    it("allows selecting a suspect and confirming vote while excluding self & Master", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({ status: "vote", players: makePlayers(4), masterId: "p1" });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          remainingSec={40}
          onAction={onAction}
        />
      );

      expect(screen.queryByRole("button", { name: /มายด์/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /ต้น/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /ก้อง/i }));
      await user.click(screen.getByRole("button", { name: /ยืนยันโหวต ก้อง/i }));
      expect(onAction).toHaveBeenCalledWith("cast_vote", { targetId: "p3" });
    });

    it("allows Master to cast a vote during vote phase so voting does not stall at (N-1)/N", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "vote",
        players: makePlayers(4),
        masterId: "p1",
        voteSubmittedIds: ["p2", "p3", "p4"],
      });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p1"
          isMaster={true}
          remainingSec={40}
          onAction={onAction}
        />
      );

      expect(screen.getByText(/ลงคะแนน 3\/4/i)).toBeInTheDocument();
      // Master cannot vote self
      expect(screen.queryByRole("button", { name: /มายด์/i })).toBeNull();
      // Master can vote and complete the tally
      await user.click(screen.getByRole("button", { name: /ก้อง/i }));
      await user.click(screen.getByRole("button", { name: /ยืนยันโหวต ก้อง/i }));
      expect(onAction).toHaveBeenCalledWith("cast_vote", { targetId: "p3" });
    });

    it("Step 1 (verdictSealed): shows most voted & grouped votes and lets Master advance", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "verdictSealed",
        players: makePlayers(4),
        masterId: "p1",
        sealedVerdict: {
          word: "หมูกระทะ",
          category: "อาหาร",
          accusedId: "p3",
          accusedName: "ก้อง",
          isTie: false,
          tiedNames: [],
          maxVotes: 2,
          voteCounts: { p3: 2 },
          voteBreakdown: [
            { voterName: "ต้น", targetName: "ก้อง" },
            { voterName: "แพรว", targetName: "ก้อง" },
          ],
        },
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);
      expect(screen.getByText(/ก้อง \(2 เสียง\)/i)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /ตรวจผู้ถูกโหวต/i }));
      expect(onAction).toHaveBeenCalledWith("reveal_verdict");
    });

    it("Step 2 (verdictChecked): announces TIE & Insider win immediately with vote breakdown", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "verdictChecked",
        players: makePlayers(4),
        masterId: "p1",
        sealedVerdict: {
          word: "หมูกระทะ",
          category: "อาหาร",
          accusedId: null,
          accusedName: null,
          isTie: true,
          tiedNames: ["ก้อง", "แพรว"],
          maxVotes: 1,
          voteCounts: { p3: 1, p4: 1 },
          voteBreakdown: [
            { voterName: "ต้น", targetName: "ก้อง" },
            { voterName: "ก้อง", targetName: "แพรว" },
          ],
        },
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);
      expect(screen.getByText("เสมอ • INSIDER ชนะ!")).toBeInTheDocument();
      expect(screen.getByText("SEALED")).toBeInTheDocument();
      expect(screen.getByText(/ต้น/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /เฉลยตัวจริง/i }));
      expect(onAction).toHaveBeenCalledWith("reveal_insider");
    });

    it("Step 3 (verdict): switches Summary/Votes tab and lets Host start next round", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "verdict",
        players: makePlayers(4),
        masterId: "p1",
        scoreboard: { citizens: 1, insider: 2, timeout: 0 },
        verdict: {
          winners: "insider",
          title: "INSIDER ชนะ!",
          detail: "ทายผิดตัว",
          word: "หมูกระทะ",
          category: "อาหาร",
          accusedId: "p3",
          accusedName: "ก้อง",
          isTie: false,
          tiedNames: [],
          maxVotes: 2,
          rolesByPlayerId: { p1: "master", p2: "commoner", p3: "commoner", p4: "insider" },
          voteBreakdown: [
            { voterName: "ต้น", targetName: "ก้อง" },
            { voterName: "แพรว", targetName: "ก้อง" },
          ],
        },
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);
      expect(screen.getByText(/INSIDER: แพรว/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "ใครโหวตใคร" }));
      expect(screen.getByText(/ก้อง \(2 เสียง\)/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /เล่นรอบถัดไป/i }));
      expect(onAction).toHaveBeenCalledWith("start_round");
    });
  });

  describe("Utilities & Transitions", () => {
    it("opens QR share modal, confirms exit, and closes modals with Escape", async () => {
      const user = userEvent.setup();
      const onLeaveGame = vi.fn();
      const room = makeRoom({ status: "phase1", players: makePlayers(4), masterId: "p1" });

      render(<GameplayTabletop {...baseProps} room={room} onLeaveGame={onLeaveGame} />);
      await user.click(screen.getByRole("button", { name: "เปิดเมนูและตั้งค่า" }));
      await user.click(screen.getByRole("button", { name: "แชร์ QR" }));
      expect(screen.getByRole("dialog", { name: /แชร์ลิงก์และ QR Code/i })).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name: /แชร์ลิงก์และ QR Code/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: "ออกจากห้อง" }));
      await user.click(screen.getByRole("button", { name: "ออกเลย" }));
      expect(onLeaveGame).toHaveBeenCalledTimes(1);
    });

    it("triggers splash, SFX, vibration, and TTS when advancing from phase1 to phase2", () => {
      const roomP1 = makeRoom({ status: "phase1", players: makePlayers(4), masterId: "p1" });
      const { rerender } = render(<GameplayTabletop {...baseProps} room={roomP1} />);

      rerender(<GameplayTabletop {...baseProps} room={{ ...roomP1, status: "phase2" }} />);
      expect(playTactileSound).toHaveBeenCalledWith("fanfare", true);
      expect(vibrate).toHaveBeenCalled();
      expect(speakThaiAnnouncement).toHaveBeenCalled();
      expect(screen.getByText("ทายคำลับถูกแล้ว!")).toBeInTheDocument();
    });
  });
});
