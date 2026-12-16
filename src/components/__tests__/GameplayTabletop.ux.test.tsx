import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GameplayTabletop } from "@/components/GameplayTabletop";
import { playTactileSound, speakThaiAnnouncement, vibrate } from "@/lib/sound";
import { makePlayers, makeRoom, makeSecret } from "@/test/fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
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

describe("GameplayTabletop UX/UI — Real-Life Circle Flow Across All Phases", () => {
  const baseProps = {
    currentPlayerId: "p1",
    secret: makeSecret({
      playerId: "p1",
      role: "master",
      word: "หมูกระทะ",
      category: "อาหารไทย",
    }),
    remainingSec: 240,
    nowMs: 1_700_000_060_000,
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

  // =========================================================================
  // PHASE 0: ROLE REVEAL
  // =========================================================================
  describe("Role Reveal Phase", () => {
    it("prevents confirming ready before peeking role card and shows feedback toast", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "roleReveal",
        masterId: "p1",
        roleReadyIds: [],
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);

      await user.click(screen.getByRole("button", { name: /พร้อมเริ่มเกม/i }));

      expect(onAction).not.toHaveBeenCalled();
      expect(
        screen.getByText(/กรุณากดค้างที่ไพ่เพื่อแง้มดูบทบาทก่อน!/i)
      ).toBeInTheDocument();
    });

    it("guards Hold-to-Peek while secret is still loading so COMMONER never flashes", () => {
      const room = makeRoom({
        status: "roleReveal",
        masterId: "p1",
        roleReadyIds: [],
      });

      render(
        <GameplayTabletop {...baseProps} room={room} secret={null} />
      );

      const roleCard = screen.getByRole("button", {
        name: "ไพ่บทบาทของคุณ กดค้างเพื่อแง้มดู",
      });
      fireEvent.pointerDown(roleCard, { pointerId: 1 });
      expect(roleCard).not.toHaveClass("is-flipped");
      expect(screen.getByText(/กำลังโหลดข้อมูลบทบาท/i)).toBeInTheDocument();
    });

    it("reveals role on hold, hides on release/pointerCancel, and supports Tap-to-Peek 3s mode", () => {
      vi.useFakeTimers();
      const room = makeRoom({
        status: "roleReveal",
        masterId: "p1",
        roleReadyIds: [],
      });
      render(<GameplayTabletop {...baseProps} room={room} />);

      const roleCard = screen.getByRole("button", {
        name: "ไพ่บทบาทของคุณ กดค้างเพื่อแง้มดู",
      });

      // Hold-to-Peek + pointerCancel
      fireEvent.pointerDown(roleCard, { pointerId: 1 });
      expect(roleCard).toHaveClass("is-flipped");
      fireEvent.pointerCancel(roleCard, { pointerId: 1 });
      expect(roleCard).not.toHaveClass("is-flipped");

      // Switch to Tap-to-Peek (3s auto-hide)
      fireEvent.click(screen.getByRole("button", { name: /สลับ: แตะ 3 วิ/i }));
      fireEvent.pointerDown(roleCard, { pointerId: 2 });
      expect(roleCard).toHaveClass("is-flipped");

      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(roleCard).not.toHaveClass("is-flipped");
      vi.useRealTimers();
    });

    it("shows accurate per-player readiness and names of players still unready, plus Master Skip in roleReveal", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "roleReveal",
        masterId: "p1",
        roleReadyIds: ["p3"],
        skipUsed: false,
      });

      render(<GameplayTabletop {...baseProps} room={room} onAction={onAction} />);

      expect(screen.getByText("1 / 4 คน")).toBeInTheDocument();
      expect(screen.getByText(/ยังไม่พร้อม: มายด์, ต้น, แพรว/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /เปลี่ยนคำลับ/i }));
      expect(onAction).toHaveBeenCalledWith("skip_word");
    });
  });

  // =========================================================================
  // PHASE 1: QUESTIONING
  // =========================================================================
  describe("Phase 1 — Questioning & Master Controls", () => {
    it("disables word skipping during Phase 1 and gives Master stamp controls, undo, and guesser picker modal", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const onSetPickingGuesser = vi.fn();
      const room = makeRoom({
        status: "phase1",
        masterId: "p1",
        skipUsed: false,
        signals: [],
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          onAction={onAction}
          onSetPickingGuesser={onSetPickingGuesser}
        />
      );

      // Even if skipUsed is false and signals is empty, Phase 1 must NOT show skip word button
      expect(screen.queryByRole("button", { name: /เปลี่ยนคำลับ/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /ใช่ \(YES\)/i }));
      expect(onAction).toHaveBeenCalledWith("stamp", { answer: "yes" });

      await user.click(screen.getByRole("button", { name: /ไม่ใช่ \(NO\)/i }));
      expect(onAction).toHaveBeenCalledWith("stamp", { answer: "no" });

      await user.click(screen.getByRole("button", { name: /ไม่รู้/i }));
      expect(onAction).toHaveBeenCalledWith("stamp", { answer: "maybe" });

      // When signals exist, Undo is shown and Skip is hidden
      const withSignals = {
        ...room,
        signals: [{ num: 1, answer: "yes" as const, timeStr: "04:50" }],
      };
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={withSignals}
          onAction={onAction}
          onSetPickingGuesser={onSetPickingGuesser}
        />
      );
      expect(screen.queryByRole("button", { name: /เปลี่ยนคำลับ/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: /ย้อนล่าสุด/i }));
      expect(onAction).toHaveBeenCalledWith("undo_stamp");

      await user.click(screen.getByRole("button", { name: /ทายถูกแล้ว!/i }));
      expect(onSetPickingGuesser).toHaveBeenCalledWith(true);

      rerender(
        <GameplayTabletop
          {...baseProps}
          room={withSignals}
          pickingGuesser={true}
          onAction={onAction}
          onSetPickingGuesser={onSetPickingGuesser}
        />
      );

      const pickerDialog = screen.getByRole("dialog", {
        name: "เลือกผู้ที่พูดคำลับถูก",
      });
      expect(pickerDialog).not.toHaveTextContent("มายด์");
      await user.click(within(pickerDialog).getByRole("button", { name: /ต้น/i }));
      expect(onSetPickingGuesser).toHaveBeenCalledWith(false);
      expect(onAction).toHaveBeenCalledWith("word_found", { guesserId: "p2" });
    });

    it("alerts Insider prominently with persistent banner & card badge when Master skips word until Insider re-peeks", () => {
      const room1 = makeRoom({
        status: "roleReveal",
        masterId: "p1",
        wordVersion: 1,
        skipUsed: false,
      });
      const insiderSecret = makeSecret({
        playerId: "p4",
        role: "insider",
        word: "หมูกระทะ",
        wordVersion: 1,
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={room1}
          currentPlayerId="p4"
          isMaster={false}
          isHost={false}
          secret={insiderSecret}
        />
      );

      // Master skips word while in roleReveal
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={{ ...room1, wordVersion: 2, skipUsed: true }}
          currentPlayerId="p4"
          isMaster={false}
          isHost={false}
          secret={{ ...insiderSecret, word: "ชานมไข่มุก", wordVersion: 2 }}
        />
      );

      expect(screen.getByRole("alert")).toHaveTextContent(
        /แจ้งเตือน INSIDER: Master สลับคำลับใหม่แล้ว/i
      );
      expect(screen.getByText(/🆕 คำลับใหม่! แง้มดูด้วย/i)).toBeInTheDocument();

      // Alert persists even if round transitions to phase1 before Insider peeks
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={{ ...room1, status: "phase1", wordVersion: 2, skipUsed: true }}
          currentPlayerId="p4"
          isMaster={false}
          isHost={false}
          secret={{ ...insiderSecret, word: "ชานมไข่มุก", wordVersion: 2 }}
        />
      );
      expect(screen.getByRole("alert")).toHaveTextContent(
        /แจ้งเตือน INSIDER: Master สลับคำลับใหม่แล้ว/i
      );

      // Once Insider peeks the updated card, the alert clears
      const secretCard = screen.getByRole("button", {
        name: "การ์ดคำลับ กดค้างเพื่อแง้มดู",
      });
      fireEvent.pointerDown(secretCard, { pointerId: 1 });
      fireEvent.pointerUp(secretCard, { pointerId: 1 });

      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByText(/🆕 คำลับใหม่! แง้มดูด้วย/i)).toBeNull();
    });

    it("locks secret word card for Commoner with toast + shake, while allowing hand-raise & suspect memo pins", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const onCycleMemo = vi.fn();
      const room = makeRoom({
        status: "phase1",
        masterId: "p1",
      });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          isHost={false}
          secret={makeSecret({
            playerId: "p2",
            role: "commoner",
            word: null,
            category: null,
          })}
          onAction={onAction}
          onCycleMemo={onCycleMemo}
        />
      );

      const secretCard = screen.getByRole("button", {
        name: "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน",
      });
      fireEvent.pointerDown(secretCard, { pointerId: 1 });
      expect(secretCard).not.toHaveClass("is-flipped");
      expect(
        screen.getByText(/ชาวบ้านไม่สามารถเปิดดูคำลับได้/i)
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /ขอจังหวะถาม/i }));
      expect(onAction).toHaveBeenCalledWith("ping_hand");

      await user.click(screen.getByRole("button", { name: /ก้อง/i }));
      expect(onCycleMemo).toHaveBeenCalledWith("p3");
    });
  });

  // =========================================================================
  // PHASE 2: INTERROGATION (Master Extend Time & Confirm Entering Vote)
  // =========================================================================
  describe("Phase 2 — Interrogation, Master Extend Time & Confirm Vote", () => {
    it("lets Master extend discussion time (+30s/+1m) both before and after 00:00, see readyToVoteIds, and confirm start_vote", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "phase2",
        masterId: "p1",
        guesserId: "p2",
        phase2DurationSec: 120,
        readyToVoteIds: ["p2", "p3"],
        signals: [
          { num: 1, answer: "yes", timeStr: "04:40" },
          { num: 2, answer: "no", timeStr: "04:20" },
        ],
        lastSignal: { num: 2, answer: "no", timeStr: "04:20" },
      });

      // Even when remainingSec === 0 (expired), Master can still extend time or confirm vote!
      const { container } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          remainingSec={0}
          onAction={onAction}
        />
      );

      expect(container.firstChild).toHaveClass("phase2-rim");
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      expect(screen.getAllByText(/หมดเวลาเจรจาแล้ว/i).length).toBeGreaterThanOrEqual(1);

      await user.click(screen.getByRole("button", { name: /\+30วิ/i }));
      expect(onAction).toHaveBeenCalledWith("extend_phase2", { seconds: 30 });

      await user.click(screen.getByRole("button", { name: /\+1นาที/i }));
      expect(onAction).toHaveBeenCalledWith("extend_phase2", { seconds: 60 });

      await user.click(screen.getByRole("button", { name: /พักเวลา/i }));
      expect(onAction).toHaveBeenCalledWith("toggle_phase2_pause");

      const voteBtn = screen.getByRole("button", {
        name: /ยืนยันเข้าโหวต \(2\/3\)/i,
      });
      await user.click(voteBtn);
      expect(onAction).toHaveBeenCalledWith("start_vote");
    });

    it("does NOT give Host (non-Master) start_vote or extend_phase2 controls, and lets non-Master toggle ready_vote", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "phase2",
        hostId: "p1",
        masterId: "p2", // Master rotated to p2, while p1 is Host
        guesserId: "p3",
        phase2DurationSec: 120,
        readyToVoteIds: ["p3"],
        signals: [{ num: 1, answer: "yes", timeStr: "04:40" }],
        lastSignal: { num: 1, answer: "yes", timeStr: "04:40" },
      });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p1"
          isMaster={false}
          isHost={true}
          secret={makeSecret({ playerId: "p1", role: "commoner", word: "หมูกระทะ" })}
          remainingSec={60}
          onAction={onAction}
        />
      );

      expect(screen.queryByRole("button", { name: /ยืนยันเข้าโหวต/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /\+30วิ/i })).toBeNull();

      await user.click(screen.getByRole("button", { name: /พร้อมโหวต \(1\/3\)/i }));
      expect(onAction).toHaveBeenCalledWith("toggle_ready_vote");

      await user.click(screen.getByRole("button", { name: /บันทึก \(1\)/i }));
      expect(screen.getByText(/บันทึกการสืบสวน \(#001\)/i)).toBeInTheDocument();
    });
  });

  // =========================================================================
  // SINGLE-PHASE VOTE, VERDICT SEALED (MASTER REVEAL), & VERDICT
  // =========================================================================
  describe("Single-Phase Vote, Sealed Reveal & Verdict", () => {
    it("allows voting for Guesser in single phase, disables self-vote, lists pending voters, and warns when vote timer expires", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "vote",
        masterId: "p1",
        guesserId: "p2",
        voteDurationSec: 60,
        voteSubmittedIds: ["p1"],
        voteTimedOut: true,
      });

      const { container } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p3"
          isMaster={false}
          isHost={false}
          remainingSec={0}
          secret={makeSecret({ playerId: "p3", role: "commoner", word: "หมูกระทะ" })}
          onAction={onAction}
        />
      );

      expect(screen.getByText(/เวลาโหวตสิ้นสุดแล้ว!/i)).toBeInTheDocument();
      expect(screen.getByText(/ยังไม่ลงคะแนน: ต้น, ก้อง, แพรว/i)).toBeInTheDocument();

      const voteGrid = container.querySelector('[data-coach-target="vote-grid"]') as HTMLElement;
      expect(within(voteGrid).queryByRole("button", { name: /มายด์/i })).toBeNull(); // Master excluded

      const selfCard = within(voteGrid).getByRole("button", { name: /ก้อง/i });
      expect(selfCard).toBeDisabled();
      expect(selfCard).toHaveTextContent("ห้ามโหวตตัวเอง");

      // Guesser (p2 "ต้น") IS selectable in single-phase vote!
      const guesserCard = within(voteGrid).getByRole("button", { name: /ต้น/i });
      expect(guesserCard).toBeEnabled();
      await user.click(guesserCard);

      await user.click(screen.getByRole("button", { name: /ยืนยันโหวต/i }));
      expect(onAction).toHaveBeenCalledWith("cast_vote", { targetId: "p2" });
    });

    it("Step 1 (verdictSealed): shows most-voted summary & grouped votes while waiting for Master reveal_verdict", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "verdictSealed",
        masterId: "p1",
        guesserId: "p2",
        sealedVerdict: {
          word: "หมูกระทะ",
          category: "อาหารไทย",
          accusedId: null,
          accusedName: null,
          isTie: true,
          tiedNames: ["ก้อง", "แพรว"],
          maxVotes: 2,
          voteCounts: { p2: 0, p3: 2, p4: 2 },
          voteBreakdown: [
            { voterName: "มายด์", targetName: "ก้อง" },
            { voterName: "ต้น", targetName: "แพรว" },
            { voterName: "แพรว", targetName: "ก้อง" },
            { voterName: "ก้อง", targetName: "แพรว" },
          ],
        },
        verdict: null,
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          isHost={false}
          onAction={onAction}
        />
      );

      expect(screen.getByText(/คะแนนโหวตสูงสุดเสมอกัน/i)).toBeInTheDocument();
      expect(screen.getByText(/ก้อง, แพรว/i)).toBeInTheDocument();
      expect(screen.getByText(/ใครโหวตใครบ้าง/i)).toBeInTheDocument();
      expect(screen.getByText(/รอ Master กดตรวจผู้ถูกโหวต/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /ตรวจผู้ถูกโหวต/i })).toBeNull();

      // Master sees Step 1 -> Step 2 action button
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p1"
          isMaster={true}
          isHost={true}
          onAction={onAction}
        />
      );

      await user.click(
        screen.getByRole("button", { name: /ตรวจผู้ถูกโหวต/i })
      );
      expect(onAction).toHaveBeenCalledWith("reveal_verdict");
    });

    it("Step 2 (verdictChecked): announces miss or tie and Insider victory while keeping real Insider sealed until reveal_insider", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();

      // Case A: Wrong person accused
      const wrongAccusedRoom = makeRoom({
        status: "verdictChecked",
        masterId: "p1",
        guesserId: "p2",
        sealedVerdict: {
          word: "หมูกระทะ",
          category: "อาหารไทย",
          accusedId: "p3",
          accusedName: "ก้อง",
          isTie: false,
          tiedNames: [],
          maxVotes: 3,
          voteCounts: { p2: 1, p3: 3, p4: 0 },
          voteBreakdown: [
            { voterName: "มายด์", targetName: "ก้อง" },
            { voterName: "ต้น", targetName: "ก้อง" },
            { voterName: "แพรว", targetName: "ก้อง" },
            { voterName: "ก้อง", targetName: "ต้น" },
          ],
        },
        verdict: null,
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={wrongAccusedRoom}
          currentPlayerId="p2"
          isMaster={false}
          isHost={false}
          onAction={onAction}
        />
      );

      expect(screen.getByText(/ก้อง ไม่ใช่ Insider!/i)).toBeInTheDocument();
      expect(screen.getByText(/ฝ่าย INSIDER ชนะรอบนี้แล้ว!/i)).toBeInTheDocument();
      expect(screen.getByText(/ใครคือ INSIDER ตัวจริง\?/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /เฉลยชื่อ Insider ตัวจริง/i })).toBeNull();

      // Case B: Tie vote -> announces tie miss & Insider victory, Master reveals Insider
      const tieRoom = makeRoom({
        status: "verdictChecked",
        masterId: "p1",
        sealedVerdict: {
          word: "หมูกระทะ",
          category: "อาหารไทย",
          accusedId: null,
          accusedName: null,
          isTie: true,
          tiedNames: ["ก้อง", "แพรว"],
          maxVotes: 2,
          voteCounts: { p2: 0, p3: 2, p4: 2 },
          voteBreakdown: [],
        },
        verdict: null,
      });

      rerender(
        <GameplayTabletop
          {...baseProps}
          room={tieRoom}
          currentPlayerId="p1"
          isMaster={true}
          isHost={true}
          onAction={onAction}
        />
      );

      expect(screen.getByText(/คะแนนเสมอกัน • ทายผิด!/i)).toBeInTheDocument();
      expect(screen.getByText(/ฝ่าย INSIDER ชนะรอบนี้แล้ว!/i)).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: /เฉลยชื่อ Insider ตัวจริง/i })
      );
      expect(onAction).toHaveBeenCalledWith("reveal_insider");
    });

    it("Step 3 (verdict): clearly shows most-voted, real Insider, toggleable vote breakdown, scoreboard, and Host-only Next Round", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const onLeaveGame = vi.fn();
      const room = makeRoom({
        status: "verdict",
        hostId: "p1",
        masterId: "p1",
        guesserId: "p2",
        scoreboard: { citizens: 1, insider: 2, timeout: 0 },
        verdict: {
          winners: "insider",
          title: "ชี้ตัวผิดคน! INSIDER ชนะ",
          detail: "ผลโหวตชี้ตัว ก้อง (3 เสียง) แต่ Insider ตัวจริงคือ แพรว!",
          word: "หมูกระทะ",
          category: "อาหารไทย",
          accusedId: "p3",
          accusedName: "ก้อง",
          isTie: false,
          tiedNames: [],
          maxVotes: 3,
          rolesByPlayerId: {
            p1: "master",
            p2: "commoner",
            p3: "commoner",
            p4: "insider",
          },
          voteBreakdown: [
            { voterName: "มายด์", targetName: "ก้อง", hit: false },
            { voterName: "ต้น", targetName: "ก้อง", hit: false },
            { voterName: "แพรว", targetName: "ก้อง", hit: false },
            { voterName: "ก้อง", targetName: "แพรว", hit: true },
          ],
        },
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          isHost={true}
          onAction={onAction}
          onLeaveGame={onLeaveGame}
        />
      );

      expect(screen.getByText(/INSIDER ชนะ!/i)).toBeInTheDocument();
      expect(screen.getByText(/ก้อง \(3 เสียง\)/i)).toBeInTheDocument();
      expect(screen.getByText(/ไม่ใช่ Insider/i)).toBeInTheDocument();
      const insiderRevealLabel = screen.getByText(/INSIDER ตัวจริงคือ/i);
      expect(insiderRevealLabel).toBeInTheDocument();
      expect(
        within(insiderRevealLabel.parentElement as HTMLElement).getByText("แพรว")
      ).toBeInTheDocument();
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();
      expect(screen.getByText(/ชาวบ้านชนะ: 1/i)).toBeInTheDocument();

      // Switch to detailed vote breakdown tab inside card & back
      await user.click(
        screen.getByRole("button", { name: /ใครโหวตใคร/i })
      );
      expect(screen.getByText(/ใครโหวตใครบ้าง/i)).toBeInTheDocument();
      expect(screen.getByText("3 เสียง")).toBeInTheDocument();
      expect(screen.getByText("1 เสียง")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: /ผลเฉลย/i })
      );
      expect(screen.getByText(/INSIDER ตัวจริงคือ/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /เล่นรอบถัดไป/i }));
      expect(onAction).toHaveBeenCalledWith("start_round");

      // Non-Host guest cannot trigger start_round, sees waiting banner and clean exit
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={room}
          currentPlayerId="p2"
          isMaster={false}
          isHost={false}
          onAction={onAction}
          onLeaveGame={onLeaveGame}
        />
      );
      expect(screen.queryByRole("button", { name: /เล่นรอบถัดไป/i })).toBeNull();
      expect(screen.getByText(/รอ Host กดเริ่มรอบถัดไป/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /ออกจากห้องกลับหน้าหลัก/i }));
      expect(onLeaveGame).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // IN-GAME UTILITIES (QR, Leave Game, Vote-Kick, Escape)
  // =========================================================================
  describe("In-Game Utilities, QR Invite & Modal Escape", () => {
    it("opens in-game QR modal, confirms active-game exit cleanly, and closes modals with Escape", async () => {
      const user = userEvent.setup();
      const onLeaveGame = vi.fn();
      const onAction = vi.fn();
      const room = makeRoom({
        status: "phase1",
        masterId: "p1",
        players: makePlayers(4),
      });

      render(
        <GameplayTabletop
          {...baseProps}
          room={room}
          onAction={onAction}
          onLeaveGame={onLeaveGame}
        />
      );

      // QR modal via unified menu
      await user.click(screen.getByRole("button", { name: /☰ เมนู/i }));
      await user.click(screen.getByRole("button", { name: /QR เชิญเพื่อนเข้าวง/i }));
      expect(
        screen.getByRole("dialog", { name: "แชร์ลิงก์และ QR Code ห้องเกม" })
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(
        screen.queryByRole("dialog", { name: "แชร์ลิงก์และ QR Code ห้องเกม" })
      ).toBeNull();

      // Vote-kick picker via unified menu
      await user.click(screen.getByRole("button", { name: /☰ เมนู/i }));
      await user.click(screen.getByRole("button", { name: /เสนอโหวตเตะ/i }));
      const kickDialog = screen.getByRole("dialog", {
        name: "เลือกผู้เล่นที่จะเสนอโหวตเตะ",
      });
      await user.click(within(kickDialog).getByRole("button", { name: /ต้น/i }));
      expect(onAction).toHaveBeenCalledWith("start_kick_vote", { targetId: "p2" });

      // Exit confirmation via unified menu invokes onLeaveGame cleanly
      await user.click(screen.getByRole("button", { name: /☰ เมนู/i }));
      await user.click(screen.getByRole("button", { name: /← ออกจากห้อง/i }));
      expect(
        screen.getByRole("dialog", { name: "ยืนยันการออกจากรอบ" })
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "ยืนยันออก" }));
      expect(onLeaveGame).toHaveBeenCalledTimes(1);
    });

    it("triggers full-screen celebration splash, fanfare, vibration, and Thai TTS when word is found and on verdict steps", async () => {
      const user = userEvent.setup();
      vi.clearAllMocks();

      const phase1Room = makeRoom({
        status: "phase1",
        masterId: "p1",
        players: makePlayers(4),
      });

      const { rerender } = render(
        <GameplayTabletop
          {...baseProps}
          room={phase1Room}
          currentPlayerId="p3"
          isMaster={false}
          isHost={false}
          secret={makeSecret({
            playerId: "p3",
            role: "commoner",
            word: null,
            category: null,
          })}
        />
      );

      // 1. Word found: phase1 -> phase2 (Commoner receives secret word asynchronously)
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={makeRoom({
            status: "phase2",
            masterId: "p1",
            guesserId: "p2",
            players: makePlayers(4),
          })}
          currentPlayerId="p3"
          isMaster={false}
          isHost={false}
          secret={makeSecret({
            playerId: "p3",
            role: "commoner",
            word: "หมูกระทะ",
            category: "อาหารไทย",
          })}
        />
      );

      const splash = screen.getByTestId("celebration-splash");
      expect(splash).toHaveTextContent(/ทายคำลับถูกแล้ว!/i);
      expect(splash).toHaveTextContent(/หมูกระทะ/);
      expect(playTactileSound).toHaveBeenCalledWith("fanfare", true);
      expect(vibrate).toHaveBeenCalledWith([80, 50, 80, 50, 180], true);
      expect(speakThaiAnnouncement).toHaveBeenCalledWith(
        "ทายถูกแล้ว! คำลับคือ หมูกระทะ",
        true
      );

      // Tap overlay dismisses immediately
      await user.click(splash);
      expect(screen.queryByTestId("celebration-splash")).toBeNull();

      // 2. Verdict miss (verdictSealed -> verdictChecked)
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={makeRoom({
            status: "verdictSealed",
            masterId: "p1",
            players: makePlayers(4),
            sealedVerdict: {
              word: "หมูกระทะ",
              category: "อาหารไทย",
              accusedId: "p3",
              accusedName: "ก้อง",
              isTie: false,
              tiedNames: [],
              maxVotes: 3,
              voteCounts: { p3: 3 },
              voteBreakdown: [],
            },
          })}
        />
      );

      rerender(
        <GameplayTabletop
          {...baseProps}
          room={makeRoom({
            status: "verdictChecked",
            masterId: "p1",
            players: makePlayers(4),
            sealedVerdict: {
              word: "หมูกระทะ",
              category: "อาหารไทย",
              accusedId: "p3",
              accusedName: "ก้อง",
              isTie: false,
              tiedNames: [],
              maxVotes: 3,
              voteCounts: { p3: 3 },
              voteBreakdown: [],
            },
          })}
        />
      );

      expect(screen.getByTestId("celebration-splash")).toHaveTextContent(
        /ก้อง ไม่ใช่ Insider!/i
      );
      expect(playTactileSound).toHaveBeenCalledWith("buzzer", true);
      expect(speakThaiAnnouncement).toHaveBeenCalledWith(
        "ก้อง ไม่ใช่อินไซเดอร์! ฝ่ายอินไซเดอร์ชนะ!",
        true
      );

      // 3. Real Insider reveal (verdictChecked -> verdict)
      rerender(
        <GameplayTabletop
          {...baseProps}
          room={makeRoom({
            status: "verdict",
            masterId: "p1",
            players: makePlayers(4),
            verdict: {
              winners: "insider",
              title: "ชี้ตัวผิดคน! INSIDER ชนะ",
              detail: "",
              word: "หมูกระทะ",
              category: "อาหารไทย",
              accusedId: "p3",
              accusedName: "ก้อง",
              isTie: false,
              tiedNames: [],
              maxVotes: 3,
              rolesByPlayerId: {
                p1: "master",
                p2: "commoner",
                p3: "commoner",
                p4: "insider",
              },
              voteBreakdown: [],
            },
          })}
        />
      );

      expect(screen.getByTestId("celebration-splash")).toHaveTextContent(
        /INSIDER ตัวจริงคือ/i
      );
      expect(screen.getByTestId("celebration-splash")).toHaveTextContent("แพรว");
      expect(playTactileSound).toHaveBeenCalledWith("dramatic", true);
      expect(speakThaiAnnouncement).toHaveBeenCalledWith(
        "อินไซเดอร์ตัวจริงคือ แพรว!",
        true
      );
    });
  });
});
