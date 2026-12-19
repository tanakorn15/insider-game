import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LobbyTabletop } from "@/components/LobbyTabletop";
import { makePlayers, makeRoom } from "@/test/fixtures";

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

describe("LobbyTabletop UX/UI — Circle Gathering, QR Share & Host Controls", () => {
  const baseProps = {
    currentPlayerId: "p1",
    nowMs: 1_700_000_010_000,
    isHost: true,
    busyAction: false,
    soundEnabled: true,
    hapticsEnabled: true,
    tableAudioOnly: false,
    trainingEnabled: true,
    error: null,
    onToggleSound: vi.fn(),
    onToggleHaptics: vi.fn(),
    onToggleTableAudio: vi.fn(),
    onToggleTraining: vi.fn(),
    onAction: vi.fn(),
    onLeaveLobby: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks starting round under 4 players and shows exact missing player count", async () => {
    const room = makeRoom({ players: makePlayers(2) });
    render(<LobbyTabletop {...baseProps} room={room} />);
    await act(async () => {});

    expect(screen.getByText("ต้องการอีก 2 คนเพื่อเริ่มเกม")).toBeInTheDocument();
    const startBtns = screen.getAllByRole("button", { name: /รอเพื่อนอีก 2 คน/i });
    startBtns.forEach((btn) => expect(btn).toBeDisabled());
  });

  it("enables start CTA at 4+ players for Host with first Master preview, while showing passive CTA to Guests", async () => {
    const room = makeRoom({ players: makePlayers(4) });
    const onAction = vi.fn();

    const { rerender } = render(
      <LobbyTabletop {...baseProps} room={room} isHost={true} onAction={onAction} />
    );
    await act(async () => {});

    expect(screen.getByText(/Master คนแรก:/i)).toBeInTheDocument();
    expect(screen.getAllByText("มายด์").length).toBeGreaterThanOrEqual(1);
    const hostStartBtn = screen.getByRole("button", {
      name: /แจกไพ่บทบาท & เริ่มเกม/i,
    });
    expect(hostStartBtn).toBeEnabled();
    hostStartBtn.click();
    expect(onAction).toHaveBeenCalledWith("start_round");

    rerender(
      <LobbyTabletop
        {...baseProps}
        room={room}
        currentPlayerId="p2"
        isHost={false}
        onAction={onAction}
      />
    );
    const guestBtn = screen.getByRole("button", {
      name: /รอ Host กดแจกไพ่บทบาท/i,
    });
    expect(guestBtn).toBeDisabled();
  });

  it("opens QR share modal, copies invite URL, and closes on Escape key", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const room = makeRoom({ code: "XY78", players: makePlayers(3) });
    render(<LobbyTabletop {...baseProps} room={room} />);

    await user.click(screen.getByRole("button", { name: /แชร์ลิงก์ห้องและ QR Code/i }));
    const dialog = screen.getByRole("dialog", { name: /แชร์ลิงก์และ QR Code ห้องเกม/i });
    expect(dialog).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByAltText("QR Code สำหรับเข้าห้อง XY78")
      ).toHaveAttribute("src", "data:image/png;base64,MOCK_QR");
    });

    const urlInput = screen.getByLabelText(/ลิงก์เชิญเข้าห้อง/i) as HTMLInputElement;
    expect(urlInput.value).toContain("/room/XY78");

    await user.click(within(dialog).getByRole("button", { name: /คัดลอก/i }));
    expect(writeText).toHaveBeenCalledWith(urlInput.value);
    expect(screen.getByText(/✓ คัดลอกแล้ว/i)).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: /แชร์ลิงก์และ QR Code ห้องเกม/i })
    ).toBeNull();
  });

  it("allows Host to add/remove bots, reorder seats, transfer Host, and configure Phase 1/2/Vote timers", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const room = makeRoom({ players: makePlayers(4, true) });

    render(<LobbyTabletop {...baseProps} room={room} onAction={onAction} />);
    await user.click(screen.getByRole("button", { name: "ตั้งค่าและเมนู" }));

    await user.click(screen.getByRole("button", { name: "+ เพิ่มบอท" }));
    expect(onAction).toHaveBeenCalledWith("add_bot");

    await user.click(screen.getByRole("button", { name: "ลบ" }));
    expect(onAction).toHaveBeenCalledWith("remove_bot", { targetId: "bot_4" });

    await user.click(screen.getByRole("button", { name: "เลื่อนที่นั่ง ต้น ขึ้น" }));
    expect(onAction).toHaveBeenCalledWith("move_seat", { targetId: "p2", direction: -1 });

    await user.click(screen.getByTitle("โอนสิทธิ์ Host ให้ ต้น"));
    expect(onAction).toHaveBeenCalledWith("transfer_host", { targetId: "p2" });

    await user.click(screen.getByRole("button", { name: /แฟ้มดำ/i }));
    expect(onAction).toHaveBeenCalledWith("set_deck", {
      deck: "all",
      decks: ["everyday", "thai", "places"],
    });

    await user.click(screen.getByRole("button", { name: "07:00" }));
    expect(onAction).toHaveBeenCalledWith("set_settings", { phase1DurationSec: 420 });

    await user.click(screen.getByRole("button", { name: "เท่าเวลาทาย" }));
    expect(onAction).toHaveBeenCalledWith("set_settings", { phase2Mode: "elapsed" });

    await user.click(screen.getByRole("button", { name: "45s" }));
    expect(onAction).toHaveBeenCalledWith("set_settings", { voteDurationSec: 45 });

    await user.click(screen.getByRole("button", { name: "สุ่มจากคนในโต๊ะ" }));
    expect(onAction).toHaveBeenCalledWith("set_settings", { masterMode: "random" });
  });

  it("locks deck and settings controls for non-Host players", async () => {
    const user = userEvent.setup();
    const room = makeRoom({ players: makePlayers(4) });
    render(
      <LobbyTabletop
        {...baseProps}
        room={room}
        currentPlayerId="p2"
        isHost={false}
      />
    );
    await user.click(screen.getByRole("button", { name: "ตั้งค่าและเมนู" }));

    expect(screen.getByText("HOST เป็นผู้เลือก")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /แฟ้มดำ/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: "03:00" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "45s" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "สุ่มจากคนในโต๊ะ" })).toBeDisabled();
  });

  it("enforces majority vote-kick rules and shows live kick banner for eligible voters", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const now = 1_700_000_010_000;
    const room = makeRoom({
      players: makePlayers(4),
      kickVote: {
        targetId: "p3",
        targetName: "ก้อง",
        initiatedById: "p1",
        initiatedByName: "มายด์",
        yesIds: ["p1"],
        noIds: [],
        createdAt: now - 5_000,
        expiresAt: now + 25_000,
      },
    });

    render(
      <LobbyTabletop
        {...baseProps}
        room={room}
        currentPlayerId="p2"
        nowMs={now}
        isHost={false}
        onAction={onAction}
      />
    );
    await act(async () => {});

    const dialog = screen.getByRole("dialog", { name: "โหวตเตะผู้เล่น" });
    expect(dialog).toHaveTextContent("มายด์ เสนอโหวตเตะ ก้อง (1/2 เสียง • 25s)");

    await user.click(screen.getByRole("button", { name: /เห็นด้วยเตะ/i }));
    expect(onAction).toHaveBeenCalledWith("cast_kick_vote", { approve: true });
  });

  it("toggles sound, haptics, table audio mode, and training settings from the lobby menu", async () => {
    const user = userEvent.setup();
    const onToggleSound = vi.fn();
    const onToggleVoice = vi.fn();
    const onToggleHaptics = vi.fn();
    const onToggleTableAudio = vi.fn();
    const onToggleTraining = vi.fn();
    const room = makeRoom({ players: makePlayers(4) });

    render(
      <LobbyTabletop
        {...baseProps}
        room={room}
        onToggleSound={onToggleSound}
        onToggleVoice={onToggleVoice}
        onToggleHaptics={onToggleHaptics}
        onToggleTableAudio={onToggleTableAudio}
        onToggleTraining={onToggleTraining}
      />
    );

    await user.click(screen.getByRole("button", { name: "ตั้งค่าและเมนู" }));
    await user.click(screen.getByRole("button", { name: /เสียงเอฟเฟกต์/i }));
    expect(onToggleSound).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /เสียงพูดประกาศ/i }));
    expect(onToggleVoice).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/พบเสียงไทย: Google ไทย/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /สั่นเตือนเวลา/i }));
    expect(onToggleHaptics).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /โหมดเสียงวงโต๊ะ/i }));
    expect(onToggleTableAudio).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /โหมดฝึกสอน/i }));
    expect(onToggleTraining).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "ตั้งค่าโต๊ะเกม" })).toBeNull();
  });
});
