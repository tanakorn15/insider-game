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

describe("HomePage UX/UI — Insider Black Onboarding, Create & Join Flow", () => {
  beforeEach(() => {
    pushMock.mockReset();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("renders Insider Black brand hero and toggles RulesModal & SFX", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    expect(screen.getByText(/BLACK EDITION/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ปิดเสียงเอฟเฟกต์/i })).toHaveTextContent("SFX ON");

    await user.click(screen.getByRole("button", { name: /ปิดเสียงเอฟเฟกต์/i }));
    expect(screen.getByRole("button", { name: /เปิดเสียงเอฟเฟกต์/i })).toHaveTextContent("SFX OFF");
    expect(localStorage.getItem("insider_sfx")).toBe("off");

    await user.click(screen.getByRole("button", { name: "เปิดกติกาเกม" }));
    expect(screen.getByRole("dialog", { name: "กติกาเกม INSIDER" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "ปิดกติกา" }));
    expect(screen.queryByRole("dialog", { name: "กติกาเกม INSIDER" })).toBeNull();
  });

  it("validates empty nickname, focuses input, and prevents creating a room", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<HomePage />);

    await user.click(screen.getByRole("button", { name: /สร้างโต๊ะเล่นเลย/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      /กรุณาระบุชื่อเล่นของคุณก่อนเปิดโต๊ะหรือเข้าร่วมห้อง/i
    );
    expect(screen.getByLabelText(/ชื่อเล่นของคุณในวง/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("distributes multi-character mobile autofill/paste across 4 code boxes and handles backspace", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    const joinTab = screen.getByRole("tab", { name: /ใส่รหัส 4 ตัว/i });
    await user.click(joinTab);
    expect(joinTab).toHaveAttribute("aria-selected", "true");

    const box1 = screen.getByLabelText("รหัสห้องตัวที่ 1") as HTMLInputElement;
    const box2 = screen.getByLabelText("รหัสห้องตัวที่ 2") as HTMLInputElement;
    const box3 = screen.getByLabelText("รหัสห้องตัวที่ 3") as HTMLInputElement;
    const box4 = screen.getByLabelText("รหัสห้องตัวที่ 4") as HTMLInputElement;

    fireEvent.change(box1, { target: { value: "q7m2" } });
    expect(box1.value).toBe("Q");
    expect(box2.value).toBe("7");
    expect(box3.value).toBe("M");
    expect(box4.value).toBe("2");

    fireEvent.paste(box1, {
      clipboardData: {
        getData: () => "ab-9k",
      },
    });
    expect(box1.value).toBe("A");
    expect(box2.value).toBe("B");
    expect(box3.value).toBe("9");
    expect(box4.value).toBe("K");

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

    expect(screen.getByRole("tab", { name: /ใส่รหัส 4 ตัว/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect((screen.getByLabelText("รหัสห้องตัวที่ 1") as HTMLInputElement).value).toBe("X");
    expect((screen.getByLabelText("รหัสห้องตัวที่ 4") as HTMLInputElement).value).toBe("2");

    await user.click(screen.getByRole("button", { name: /กลับเข้าวงล่าสุด \(ZX45\)/i }));
    expect(pushMock).toHaveBeenCalledWith("/room/ZX45");
  });

  it("submits create room with trimmed nickname & multiple selected decks, saves session, and navigates", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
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
    await user.type(screen.getByLabelText(/ชื่อเล่นของคุณในวง/i), "  ต้น  ");
    // Uncheck 2 decks so "thai" + "black" remain selected
    await user.click(screen.getByRole("button", { name: /ข้าวของในชีวิต/i }));
    await user.click(screen.getByRole("button", { name: /สถานที่ & ปรากฏการณ์/i }));
    expect(screen.getByText(/ไทย & ป๊อป \+ แฟ้มดำ/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /สร้างโต๊ะเล่นเลย/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/room/Q7M2");
    });
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(sentBody.decks).toEqual(["thai", "black"]);
    expect(sentBody.deck).toBe("all");
    expect(localStorage.getItem("insider_player_name")).toBe("ต้น");
    expect(localStorage.getItem("insider_last_room")).toBe("Q7M2");
    expect(localStorage.getItem("insider_session_Q7M2")).toContain("tok_123");
  });

  it("shows code validation error when attempting to join with incomplete room code", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    await user.click(screen.getByRole("tab", { name: /ใส่รหัส 4 ตัว/i }));
    await user.type(screen.getByLabelText(/ชื่อเล่นของคุณในวง/i), "ก้อง");
    await user.click(screen.getByRole("button", { name: /เข้าโต๊ะด้วยรหัส/i }));

    expect(screen.getByText(/กรุณากรอกรหัสห้องให้ครบ 4 หลัก/i)).toBeInTheDocument();
    expect(screen.getByLabelText("รหัสห้องตัวที่ 1")).toHaveFocus();
  });
});
