import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LandscapeGuard } from "@/components/LandscapeGuard";
import { RulesModal } from "@/components/RulesModal";
import { SoftSpotlight } from "@/components/SoftSpotlight";
import RoomPage from "@/app/room/[code]/page";
import { makePlayers, makeRoom } from "@/test/fixtures";
import type { PublicRoomState } from "@/lib/types";
import { playTactileSound, vibrate } from "@/lib/sound";

const pushMock = vi.fn();
let snapshotCb:
  | ((snap: {
      exists: () => boolean;
      data: () => PublicRoomState;
      metadata?: { fromCache: boolean };
    }) => void)
  | null = null;
let snapshotErrCb: ((err: Error) => void) | null = null;

vi.mock("next/navigation", () => ({
  useParams: () => ({ code: "ab12" }),
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCK_QR"),
  },
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db, _col, code) => ({ code })),
  onSnapshot: vi.fn((_ref, optionsOrNext, maybeNext, maybeErr) => {
    if (typeof optionsOrNext === "function") {
      snapshotCb = optionsOrNext;
      snapshotErrCb = maybeNext ?? null;
    } else {
      snapshotCb = maybeNext ?? null;
      snapshotErrCb = maybeErr ?? null;
    }
    return vi.fn();
  }),
}));

vi.mock("@/lib/firebaseClient", () => ({
  getClientDb: () => ({}),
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
  syncWakeLock: vi.fn().mockResolvedValue(undefined),
  unlockAudio: vi.fn(),
  vibrate: vi.fn(),
  warmUpThaiVoices: vi.fn().mockReturnValue(null),
}));

describe("Overlays & RoomPage UX/UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    snapshotCb = null;
    snapshotErrCb = null;
  });

  it("renders 5-page RulesModal booklet starting at P.01, supports flipping to P.05 vote rules, and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(<RulesModal open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(<RulesModal open={true} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "กติกาเกม INSIDER" });
    expect(dialog).toHaveTextContent("P.01 / 05");
    expect(dialog).toHaveTextContent(/เป้าหมายของเกม/i);

    // Flip to Page 2 and test interactive role card flip
    await user.click(screen.getByRole("button", { name: /หน้าถัดไป/i }));
    expect(dialog).toHaveTextContent("P.02 / 05");
    const masterCard = screen.getByRole("button", { name: /การ์ดบทบาท MASTER/i });
    expect(masterCard).toHaveAttribute("aria-pressed", "false");
    await user.click(masterCard);
    expect(masterCard).toHaveAttribute("aria-pressed", "true");

    // Jump straight to P.05 vote rules
    await user.click(screen.getByRole("button", { name: /ข้ามไปหน้าโหวต/i }));
    expect(dialog).toHaveTextContent("P.05 / 05");
    expect(dialog).toHaveTextContent(/ฝ่าย Insider ชนะทันที/i);
    expect(dialog).toHaveTextContent(/Master กดตรวจผู้ถูกโหวต/i);

    // Reopen always resets to P.01
    rerender(<RulesModal open={false} onClose={onClose} />);
    rerender(<RulesModal open={true} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "กติกาเกม INSIDER" })).toHaveTextContent("P.01 / 05");

    await user.click(screen.getByRole("button", { name: "ปิดกติกา" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("allows dismissing LandscapeGuard overlay on mobile landscape", async () => {
    const user = userEvent.setup();
    const { container } = render(<LandscapeGuard />);
    const guard = container.firstChild as HTMLElement;

    expect(guard).not.toHaveClass("is-dismissed");
    await user.click(screen.getByRole("button", { name: "เล่นแนวนอนต่อไป" }));
    expect(guard).toHaveClass("is-dismissed");
  });

  it("positions SoftSpotlight around a visible target and invokes Next / Opt-Out", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const onDismiss = vi.fn();
    const onOptOut = vi.fn();

    const target = document.createElement("button");
    target.setAttribute("data-coach-target", "test-btn");
    target.getBoundingClientRect = () =>
      ({
        left: 100,
        top: 120,
        width: 140,
        height: 44,
        right: 240,
        bottom: 164,
        x: 100,
        y: 120,
        toJSON: () => {},
      }) as DOMRect;
    document.body.appendChild(target);

    render(
      <SoftSpotlight
        step={{
          key: "test:0",
          selector: '[data-coach-target="test-btn"]',
          badge: "ฝึกสอน 1/2",
          title: "แตะปุ่มนี้",
          desc: "คำอธิบายสั้นๆ",
          hasNext: true,
        }}
        onNext={onNext}
        onDismiss={onDismiss}
        onOptOut={onOptOut}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("แตะปุ่มนี้")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /ถัดไป/i }));
    expect(onNext).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "ไม่ต้องสอนอีก" }));
    expect(onOptOut).toHaveBeenCalledTimes(1);

    target.remove();
  });

  it("shows Room Not Found screen when room document does not exist", async () => {
    const user = userEvent.setup();
    render(<RoomPage />);

    act(() => {
      snapshotCb?.({
        exists: () => false,
        data: () => makeRoom(),
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/ไม่พบห้อง AB12/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "กลับหน้าหลัก" }));
    expect(pushMock).toHaveBeenCalledWith("/");
  });

  it("supports mid-game waitlist queue view when friend joins via invite link during active game", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          playerId: "p5",
          playerToken: "tok_p5",
          queued: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<RoomPage />);
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () =>
          makeRoom({
            code: "AB12",
            status: "phase1",
            masterId: "p1",
            players: makePlayers(4),
          }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText("เข้าร่วมวง AB12")).toBeInTheDocument();
    });

    // Duplicate name (even with extra spaces) warns immediately and blocks submit
    const nameInput = screen.getByLabelText(/ตั้งชื่อเล่นของคุณ/i);
    await user.type(nameInput, "  ต้น  ");
    expect(
      screen.getByText(/ชื่อ “ต้น” มีคนใช้ในห้องนี้แล้ว/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /เข้าคิวรอรอบถัดไป/i })
    ).toBeDisabled();

    await user.clear(nameInput);
    await user.type(nameInput, "เจ");
    await user.click(screen.getByRole("button", { name: /เข้าคิวรอรอบถัดไป/i }));

    await waitFor(() => {
      expect(localStorage.getItem("insider_session_AB12")).toContain("tok_p5");
    });

    // Next snapshot shows p5 inside pendingPlayers
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () =>
          makeRoom({
            code: "AB12",
            status: "phase1",
            masterId: "p1",
            players: makePlayers(4),
            pendingPlayers: [
              { id: "p5", name: "เจ", seatIndex: 4, joinedAt: 1, isBot: false },
            ],
          }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText("รอคิวเข้าวงรอบถัดไป")).toBeInTheDocument();
    });
  });

  it("notifies player when they are vote-kicked out of the room", async () => {
    localStorage.setItem(
      "insider_session_AB12",
      JSON.stringify({ playerId: "p2", playerToken: "tok_2" })
    );

    render(<RoomPage />);
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () => makeRoom({ code: "AB12", players: makePlayers(4) }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText("4 / 8 SEATED")).toBeInTheDocument();
    });

    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () =>
          makeRoom({
            code: "AB12",
            players: makePlayers(4).filter((p) => p.id !== "p2"),
            systemNotice: "โหวตนำ ต้น ออกจากห้องสำเร็จ (2/3 เสียง)",
          }),
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /โหวตนำ ต้น ออกจากห้องสำเร็จ/i
      );
    });
    expect(localStorage.getItem("insider_session_AB12")).toBeNull();
  });

  it("does NOT trigger ping_hand on Space key when focus is on role='button' secret card, and triggers vibration+audio warning near timeout", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "insider_session_AB12",
      JSON.stringify({ playerId: "p2", playerToken: "tok_2" })
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          playerId: "p2",
          role: "commoner",
          word: null,
          category: null,
          serverNow: Date.now(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<RoomPage />);
    const now = Date.now();
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () =>
          makeRoom({
            code: "AB12",
            status: "phase1",
            masterId: "p1",
            phase1DurationSec: 300,
            phaseStartedAt: now - 275_000, // 25s left (< 30s warning threshold!)
            players: makePlayers(4),
          }),
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน" })
      ).toBeInTheDocument();
    });

    // Warning vibration + audio should have fired for <= 30s remaining
    expect(vibrate).toHaveBeenCalled();
    expect(playTactileSound).toHaveBeenCalledWith("warning", true);

    const cardEl = screen.getByRole("button", {
      name: "การ์ดคำลับถูกล็อกสำหรับชาวบ้าน",
    });
    cardEl.focus();
    const callsBeforeSpace = fetchSpy.mock.calls.length;
    await user.keyboard(" ");
    // Pressing Space on the role="button" card must NOT send ping_hand action
    const newActionCalls = fetchSpy.mock.calls
      .slice(callsBeforeSpace)
      .filter(([url]) => String(url).includes("/api/room/action"));
    expect(newActionCalls).toHaveLength(0);
  });

  it("does NOT refetch /api/room/secret on unrelated room updates (no refetch storm) and shows reconnect banner on error", async () => {
    localStorage.setItem(
      "insider_session_AB12",
      JSON.stringify({ playerId: "p2", playerToken: "tok_2" })
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          playerId: "p2",
          role: "commoner",
          word: null,
          category: null,
          serverNow: Date.now(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<RoomPage />);
    const baseRoom = makeRoom({
      code: "AB12",
      status: "phase1",
      masterId: "p1",
      phase1DurationSec: 300,
      phaseStartedAt: Date.now() - 10_000,
      players: makePlayers(4),
      signals: [],
    });

    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () => baseRoom,
        metadata: { fromCache: false },
      });
    });

    await waitFor(() => {
      const secretCalls = fetchSpy.mock.calls.filter(([url]) =>
        String(url).includes("/api/room/secret")
      );
      expect(secretCalls).toHaveLength(1);
    });

    // Unrelated room update (new signal stamp, updated timestamp)
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () => ({
          ...baseRoom,
          signals: [{ num: 1, answer: "yes", timeStr: "04:50" }],
          updatedAt: Date.now() + 1000,
        }),
        metadata: { fromCache: false },
      });
    });

    await waitFor(() => {
      const secretCalls = fetchSpy.mock.calls.filter(([url]) =>
        String(url).includes("/api/room/secret")
      );
      expect(secretCalls).toHaveLength(1);
    });

    // Simulate Firestore stream error -> non-blocking reconnect banner appears
    act(() => {
      snapshotErrCb?.(new Error("unavailable"));
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/กำลังเชื่อมต่อใหม่/i);
    });
  });

  it("shows Host offline recovery banner and sends claim_host with requestId", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "insider_session_AB12",
      JSON.stringify({ playerId: "p2", playerToken: "tok_2" })
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, serverNow: Date.now() }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<RoomPage />);
    act(() => {
      snapshotCb?.({
        exists: () => true,
        data: () =>
          makeRoom({
            code: "AB12",
            status: "lobby",
            hostId: "p1",
            players: makePlayers(4),
            lastSeenByPlayerId: {
              p1: Date.now() - 60_000, // > 45s offline
              p2: Date.now(),
            },
          }),
        metadata: { fromCache: false },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "รับช่วงเป็น Host" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "รับช่วงเป็น Host" }));

    await waitFor(() => {
      const claimCall = fetchSpy.mock.calls.find(([, init]) => {
        const body = typeof init?.body === "string" ? init.body : "";
        return body.includes('"action":"claim_host"');
      });
      expect(claimCall).toBeTruthy();
      const parsed = JSON.parse(String(claimCall?.[1]?.body));
      expect(typeof parsed.requestId).toBe("string");
      expect(parsed.requestId.length).toBeGreaterThan(5);
    });
  });
});
