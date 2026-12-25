import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatWorkedMinutes, WorkedTimeForm } from "./WorkedTimeForm.jsx";

const field = name => screen.getByRole("spinbutton", { name });

describe("worked time form", () => {
  it("formats durations as hours and minutes", () => {
    expect(formatWorkedMinutes(0)).toBe("0 min");
    expect(formatWorkedMinutes(45)).toBe("45 min");
    expect(formatWorkedMinutes(120)).toBe("2 h");
    expect(formatWorkedMinutes(125)).toBe("2 h 05 min");
  });

  it("takes the cleaner's start and finish, shows a failure, then the rounded result after a retry", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ minutes: 120 });
    render(<WorkedTimeForm language="en" work={{}} touchUp onSave={save} />);
    expect(screen.getByLabelText("I started at")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("I started at"), { target: { value: "09:05" } });
    fireEvent.change(screen.getByLabelText("I finished at"), { target: { value: "11:03" } });
    expect(screen.getByText("Total: 1 h 58 min")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Send hours" }));
    expect(screen.getByText("After you send, only the manager can change these hours.")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save hours");
    fireEvent.click(screen.getByRole("button", { name: "Yes, send" }));
    expect(await screen.findByText("Waiting for approval · 9:05 AM – 11:03 AM · 2 h")).toBeVisible();
    expect(save).toHaveBeenLastCalledWith({ start: "09:05", end: "11:03" });
    expect(screen.queryByLabelText("I started at")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("does not let a cleaner send without both times or with the same time, and counts past midnight", () => {
    render(<WorkedTimeForm language="en" work={{}} onSave={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Send hours" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("I started at"), { target: { value: "22:00" } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("I finished at"), { target: { value: "22:00" } });
    expect(button).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Start and finish are the same time, or almost");
    fireEvent.change(screen.getByLabelText("I finished at"), { target: { value: "22:02" } });
    expect(button).toBeDisabled();
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByText(/^Total:/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("I finished at"), { target: { value: "22:03" } });
    expect(button).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("I finished at"), { target: { value: "01:30" } });
    expect(screen.getByText("Total: 3 h 30 min (next day)")).toBeVisible();
    expect(button).toBeEnabled();
  });

  it("writes the times in the cleaner's language", () => {
    render(<WorkedTimeForm language="pt-BR" work={{ reportedMinutes: 195, reportedStart: "09:05", reportedEnd: "12:20" }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Aguardando aprovação · 9:05 – 12:20 · 3 h 15 min");
  });

  it("shows an existing submission in read-only form even after approval is removed", () => {
    const { rerender } = render(<WorkedTimeForm language="en"
      work={{ reportedMinutes: 60, approvedMinutes: 75 }} />);
    expect(screen.getByText("Hours sent · 1 h")).toBeVisible();
    rerender(<WorkedTimeForm language="en" work={{ reportedMinutes: 60 }} />);
    expect(screen.getByText("Waiting for approval · 1 h")).toBeVisible();
    expect(screen.queryByLabelText("I started at")).not.toBeInTheDocument();
  });

  it("shows the manager the times the cleaner reported next to the approval", () => {
    render(<WorkedTimeForm manager language="en" onSave={vi.fn()}
      work={{ reportedMinutes: 195, reportedStart: "22:05", reportedEnd: "01:20", approvedMinutes: 180, payoutCents: 7500 }} />);
    expect(screen.getByText("Reported by the cleaner · 10:05 PM – 1:20 AM (next day) · 3 h 15 min")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Approved · 3 h · $75.00");
  });

  it.each([["es", /· \$1,075\.00$/], ["pt", /· US\$\s1\.075,00$/]])("writes the approved amount like the rest of the app in %s", (language, amount) => {
    render(<WorkedTimeForm manager language={language} work={{ approvedMinutes: 180, payoutCents: 107500 }} />);
    expect(screen.getByRole("status")).toHaveTextContent(amount);
  });

  it("says when the approved amount was adjusted, so it does not look like a wrong calculation", () => {
    const work = { approvedMinutes: 125, payoutCents: 8050 };
    const { rerender } = render(<WorkedTimeForm language="en" manager work={{ ...work, adjusted: true }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Approved · 2 h 05 min · $80.50 (adjusted amount)");
    rerender(<WorkedTimeForm language="en" manager work={{ ...work, adjusted: false }} />);
    expect(screen.getByRole("status")).toHaveTextContent(/\$80\.50$/);
  });

  it("shows an approval to the cleaner without any way to change it", () => {
    render(<WorkedTimeForm language="en" work={{ approvedMinutes: 0, payoutCents: 0 }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Approved · 0 min · $0.00");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lets the manager correct an unpaid approval, but not a paid one", async () => {
    const save = vi.fn().mockResolvedValue({ minutes: 130, payoutCents: 5200 });
    const { rerender } = render(<WorkedTimeForm manager language="en"
      work={{ reportedMinutes: 120, approvedMinutes: 120, payoutCents: 4800 }} onSave={save} />);
    expect(screen.getByRole("status")).toHaveTextContent("Approved · 2 h · $48.00");
    fireEvent.click(screen.getByRole("button", { name: "Correct hours" }));
    expect(field("Hours")).toHaveValue(2);
    fireEvent.change(field("Minutes"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve hours" }));
    expect(await screen.findByText("Approved · 2 h 10 min · $52.00")).toBeVisible();
    expect(save).toHaveBeenCalledWith(130);

    rerender(<WorkedTimeForm manager paid language="en"
      work={{ approvedMinutes: 120, payoutCents: 4800 }} onSave={save} />);
    expect(screen.queryByRole("button", { name: "Correct hours" })).not.toBeInTheDocument();
  });
  it("offers approval removal before payment", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const work = { reportedMinutes: 60, approvedMinutes: 60, payoutCents: 2000 };
    const { rerender } = render(<WorkedTimeForm manager language="en" work={work} onRemoveApproval={remove} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove approval" }));
    expect(remove).toHaveBeenCalledOnce();
    rerender(<WorkedTimeForm manager paid language="en" work={work} onRemoveApproval={remove} />);
    expect(screen.queryByRole("button", { name: "Remove approval" })).not.toBeInTheDocument();
  });

});
