import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/lib/sound", () => ({
  playTactileSound: vi.fn(),
}));

describe("HomePage UX/UI — Onboarding, Create & Join Circle Flow", () => {
  beforeEach(() => {
    pushMock.mockReset();
    window.history.replaceState({}, "", "/");
  });

  it("updates live seat preview badge as player types their nickname", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    const input = screen.getByLabelText(/ชื่อเล่นของคุณ/i);
    expect(screen.getByText("ผู้เล่นใหม่")).toBeInTheDocument();
    expect(screen.getByText("?")).toBeInTheDocument();

    await user.type(input, "มายด์");
    expect(screen.getByText("มายด์")).toBeInTheDocument();
    expect(screen.getByText("ม")).toBeInTheDocument();
  });

  it("validates empty nickname, focuses input, and prevents creating a room", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<HomePage />);

    const createBtn = screen.getByRole("button", {
      name: /เปิดโต๊ะใหม่.*CREATE ROOM/i,
    });
    await user.click(createBtn);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /กรุณาระบุชื่อเล่นของคุณก่อนเปิดโต๊ะหรือเข้าร่วมห้อง/i
    );
    expect(screen.getByLabelText(/ชื่อเล่นของคุณ/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("switches interactive 3D role fan tooltips via click and keyboard", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    expect(screen.getByText(/แฝงตัวรู้คำลับ คอยชี้นำอย่างแนบเนียน/i)).toBeInTheDocument();

    const masterCard = screen.getByRole("button", { name: "ไพ่บทบาท Master" });
    await user.click(masterCard);
    expect(masterCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/ผู้รู้คำลับ ตอบได้แค่ ใช่ \/ ไม่ใช่ \/ ไม่รู้/i)).toBeInTheDocument();

    const commonerCard = screen.getByRole("button", { name: "ไพ่บทบาท Commoner" });
    commonerCard.focus();
    await user.keyboard("{Enter}");
    expect(commonerCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/ชาวบ้านช่วยกันทายคำและจับผิดไส้ศึก/i)).toBeInTheDocument();
  });

  it("updates selected deck summary and persists SFX toggle in localStorage", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    const thaiDeckBtn = screen.getByRole("button", { name: /วัฒนธรรมไทย & ป๊อป/i });
    await user.click(thaiDeckBtn);
    expect(thaiDeckBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/สำรับที่เลือก:/i).parentElement).toHaveTextContent(
      "วัฒนธรรมไทย & ป๊อป"
    );

    const sfxBtn = screen.getByRole("button", { name: /SFX: ON/i });
    await user.click(sfxBtn);
    expect(screen.getByRole("button", { name: /SFX: OFF/i })).toBeInTheDocument();
    expect(localStorage.getItem("insider_sfx")).toBe("off");
  });

  it("distributes multi-character mobile autofill/paste in both onChange and onPaste across 4 code boxes", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    const joinTab = screen.getByRole("tab", { name: /เข้าห้องเพื่อน/i });
    await user.click(joinTab);
    expect(joinTab).toHaveAttribute("aria-selected", "true");

    const box1 = screen.getByLabelText("รหัสห้องตัวที่ 1") as HTMLInputElement;
    const box2 = screen.getByLabelText("รหัสห้องตัวที่ 2") as HTMLInputElement;
    const box3 = screen.getByLabelText("รหัสห้องตัวที่ 3") as HTMLInputElement;
    const box4 = screen.getByLabelText("รหัสห้องตัวที่ 4") as HTMLInputElement;

    // Simulate mobile keyboard autofill/paste firing onChange with 4 chars
    fireEvent.change(box1, { target: { value: "q7m2" } });
    expect(box1.value).toBe("Q");
    expect(box2.value).toBe("7");
    expect(box3.value).toBe("M");
    expect(box4.value).toBe("2");

    // Simulate onPaste as well
    fireEvent.paste(box1, {
      clipboardData: {
        getData: () => "ab-9k",
      },
    });
    expect(box1.value).toBe("A");
    expect(box2.value).toBe("B");
    expect(box3.value).toBe("9");
    expect(box4.value).toBe("K");

    // Backspace on empty box moves focus backward
    await user.clear(box4);
    box4.focus();
    await user.keyboard("{Backspace}");
    expect(box3).toHaveFocus();
  });

  it("prefills 4-char code from ?join= URL and shows one-tap resume button for recent room", async () => {
    const user = userEvent.setup();
    localStorage.setItem("insider_last_room", "ZX45");
    localStorage.setItem(
      "insider_session_ZX45",
      JSON.stringify({ playerId: "p1", playerToken: "tok" })
    );
    window.history.replaceState({}, "", "/?join=xk72");

    render(<HomePage />);

    expect(screen.getByRole("tab", { name: /เข้าห้องเพื่อน/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect((screen.getByLabelText("รหัสห้องตัวที่ 1") as HTMLInputElement).value).toBe("X");
    expect((screen.getByLabelText("รหัสห้องตัวที่ 4") as HTMLInputElement).value).toBe("2");

    const resumeBtn = screen.getByRole("button", { name: /กลับเข้าวงล่าสุด \(ZX45\)/i });
    await user.click(resumeBtn);
    expect(pushMock).toHaveBeenCalledWith("/room/ZX45");
  });

  it("submits create room with trimmed nickname & deck, saves session, and navigates", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          roomCode: "Q7M2",
          playerId: "p_host",
          playerToken: "tok_123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<HomePage />);
    await user.type(screen.getByLabelText(/ชื่อเล่นของคุณ/i), "  ต้น  ");
    await user.click(screen.getByRole("button", { name: /แฟ้มดำ/i }));
    await user.click(
      screen.getByRole("button", { name: /เปิดโต๊ะใหม่.*CREATE ROOM/i })
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/room/Q7M2");
    });
    expect(localStorage.getItem("insider_player_name")).toBe("ต้น");
    expect(localStorage.getItem("insider_last_room")).toBe("Q7M2");
    expect(localStorage.getItem("insider_session_Q7M2")).toContain("tok_123");
  });

  it("shows code validation error when attempting to join with incomplete room code", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    await user.type(screen.getByLabelText(/ชื่อเล่นของคุณ/i), "ก้อง");
    await user.click(screen.getByRole("button", { name: /เข้าร่วมโต๊ะด้วยรหัสนี้/i }));

    expect(screen.getByText(/กรุณากรอกรหัสห้องให้ครบ 4 หลัก/i)).toBeInTheDocument();
    expect(screen.getByLabelText("รหัสห้องตัวที่ 1")).toHaveFocus();
  });
});
