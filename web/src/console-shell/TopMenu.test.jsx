import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import TopMenu from "./TopMenu.jsx";

afterEach(cleanup);

describe("TopMenu phone sheet lab extras", () => {
  test("choosing in a select or changing a checkbox does not close the sheet", () => {
    const onChange = vi.fn();
    render(<TopMenu brand={{ mark: "T", name: "Test" }} extra={<label>Business <select aria-label="Business" onChange={onChange}><option value="one">One</option><option value="two">Two</option></select><input aria-label="Use this business" type="checkbox" /></label>} />);
    fireEvent.click(screen.getByTestId("menu-button"));
    expect(screen.getByTestId("menu-sheet")).toBeInTheDocument();
    const sheet = within(screen.getByTestId("menu-sheet"));
    fireEvent.change(sheet.getByLabelText("Business"), { target: { value: "two" } });
    fireEvent.click(sheet.getByLabelText("Use this business"));
    expect(onChange).toHaveBeenCalledOnce();
    expect(sheet.getByLabelText("Use this business")).toBeChecked();
    expect(screen.getByTestId("menu-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("menu-button")).toHaveAttribute("aria-expanded", "true");
  });
});
