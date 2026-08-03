import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { StarJarWidget } from "./StarJarWidget";

describe("StarJarWidget", () => {
  it("renders current/next and accessible remaining", () => {
    render(<StarJarWidget currentStars={127} nextMilestone={150} />);
    expect(screen.getByTestId("star-jar-ratio")).toHaveTextContent("127/150");
    expect(screen.getByLabelText("127 stars, 23 needed for next reward")).toBeInTheDocument();
    expect(screen.getByTestId("star-jar-fill")).toHaveStyle({ height: `${(127 / 150) * 100}%` });
  });

  it("clamps fill at 100% when current exceeds milestone", () => {
    render(<StarJarWidget currentStars={200} nextMilestone={150} />);
    expect(screen.getByTestId("star-jar-fill")).toHaveStyle({ height: "100%" });
    expect(screen.getByLabelText("200 stars, 0 needed for next reward")).toBeInTheDocument();
  });
});
