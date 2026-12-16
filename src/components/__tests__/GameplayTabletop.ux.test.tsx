import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GameplayTabletop } from "@/components/GameplayTabletop";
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
  playTactileSound: vi.fn(),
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

    it("keeps verdict card sealed until Master authorizes reveal_verdict", async () => {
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
          voteCounts: { p2: 0, p3: 2, p4: 2 },
          voteBreakdown: [
            { voterName: "มายด์", targetName: "ก้อง" },
            { voterName: "ต้น", targetName: "แพรว" },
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

      expect(screen.getByText(/คะแนนโหวตเสมอกัน!/i)).toBeInTheDocument();
      expect(screen.getAllByText(/รอ Master กดอนุญาตเปิดการ์ดเฉลย/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByRole("button", { name: /อนุญาตเปิดการ์ดเฉลย/i })).toBeNull();

      // Master sees reveal authorization button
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
        screen.getByRole("button", { name: /อนุญาตเปิดการ์ดเฉลย/i })
      );
      expect(onAction).toHaveBeenCalledWith("reveal_verdict");
    });

    it("shows Verdict card, scoreboard, all mobile role badges, and restricts Next Round to Host", async () => {
      const user = userEvent.setup();
      const onAction = vi.fn();
      const onLeaveGame = vi.fn();
      const room = makeRoom({
        status: "verdict",
        hostId: "p1",
        masterId: "p1",
        guesserId: "p2",
        scoreboard: { citizens: 2, insider: 1, timeout: 0 },
        verdict: {
          winners: "citizens",
          title: "ปิดคดี! ชาวบ้าน & Master ชนะ",
          detail: "ผลโหวตชี้ตัว แพรว (3 เสียง) ซึ่งเป็น Insider ตัวจริง!",
          word: "หมูกระทะ",
          category: "อาหารไทย",
          accusedId: "p4",
          rolesByPlayerId: {
            p1: "master",
            p2: "commoner",
            p3: "commoner",
            p4: "insider",
          },
          voteBreakdown: [
            { voterName: "มายด์", targetName: "แพรว", hit: true },
            { voterName: "ต้น", targetName: "แพรว", hit: true },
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

      expect(screen.getByText(/CASE SOLVED/i)).toBeInTheDocument();
      expect(screen.getByText(/ชาวบ้านชนะ: 2/i)).toBeInTheDocument();
      expect(screen.getByText(/แพรว:/)).toBeInTheDocument();
      expect(screen.getByText("หมูกระทะ")).toBeInTheDocument();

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

      // QR modal in active gameplay
      await user.click(screen.getByRole("button", { name: "QR เชิญเพื่อน" }));
      expect(
        screen.getByRole("dialog", { name: "แชร์ลิงก์และ QR Code ห้องเกม" })
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(
        screen.queryByRole("dialog", { name: "แชร์ลิงก์และ QR Code ห้องเกม" })
      ).toBeNull();

      // Vote-kick picker
      await user.click(screen.getByRole("button", { name: /👢 โหวตเตะ/i }));
      const kickDialog = screen.getByRole("dialog", {
        name: "เลือกผู้เล่นที่จะเสนอโหวตเตะ",
      });
      await user.click(within(kickDialog).getByRole("button", { name: /ต้น/i }));
      expect(onAction).toHaveBeenCalledWith("start_kick_vote", { targetId: "p2" });

      // Exit confirmation invokes onLeaveGame cleanly
      await user.click(screen.getByRole("button", { name: /← ออก/i }));
      expect(
        screen.getByRole("dialog", { name: "ยืนยันการออกจากรอบ" })
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "ยืนยันออก" }));
      expect(onLeaveGame).toHaveBeenCalledTimes(1);
    });
  });
});
