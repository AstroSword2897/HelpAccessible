/** S3-3: the delete-account form. Needs the password and DELETE; errors keep the form usable. */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import { DeleteAccountSection } from "./DeleteAccountSection";

const requests: { password?: string }[] = [];

function fill(password: string, confirmation: string) {
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: confirmation } });
}

beforeEach(() => {
  requests.length = 0;
});

describe("DeleteAccountSection (S3-3)", () => {
  it("keeps the button disabled until the password and DELETE are both entered", () => {
    render(<DeleteAccountSection onDeleted={vi.fn()} />);
    const button = screen.getByRole("button", { name: /Delete my account/i });

    expect(button).toBeDisabled();
    fill("secret", "delete");
    expect(button).toBeDisabled();
    fill("", "DELETE");
    expect(button).toBeDisabled();
    fill("secret", "DELETE");
    expect(button).toBeEnabled();
  });

  it("sends the password and runs onDeleted after the server deletes the account", async () => {
    server.use(
      http.delete("/api/auth/account", async ({ request }) => {
        requests.push((await request.json()) as { password?: string });
        return HttpResponse.json({ ok: true });
      }),
    );
    const onDeleted = vi.fn();
    render(<DeleteAccountSection onDeleted={onDeleted} />);

    fill("secret", "DELETE");
    fireEvent.click(screen.getByRole("button", { name: /Delete my account/i }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(requests).toEqual([{ password: "secret" }]);
  });

  it("shows the server's message and stays usable when the password is wrong", async () => {
    server.use(http.delete("/api/auth/account", () => HttpResponse.json({ message: "Password is incorrect." }, { status: 400 })));
    const onDeleted = vi.fn();
    render(<DeleteAccountSection onDeleted={onDeleted} />);

    fill("wrong", "DELETE");
    fireEvent.click(screen.getByRole("button", { name: /Delete my account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Password is incorrect.");
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Delete my account/i })).toBeEnabled();
  });

  it("explains the 501 refusal", async () => {
    server.use(
      http.delete("/api/auth/account", () =>
        HttpResponse.json({ error: { code: "ACCOUNT_DELETION_UNAVAILABLE", message: "Account deletion is unavailable." } }, { status: 501 }),
      ),
    );
    render(<DeleteAccountSection onDeleted={vi.fn()} />);

    fill("secret", "DELETE");
    fireEvent.click(screen.getByRole("button", { name: /Delete my account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Account deletion is unavailable.");
  });
});
