import { render, screen } from "@testing-library/react";
import { renderMarkdown } from "@/lib/markdown";

function RenderMarkdown({ text }: { text: string }) {
  return <span data-testid="md">{renderMarkdown(text)}</span>;
}

describe("renderMarkdown", () => {
  const linksIn = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("a")).map((a) => [a.getAttribute("href"), a.textContent]);

  it("renders inline formatting, nested emphasis, and markdown links", () => {
    render(<RenderMarkdown text="**bold _both_** ~~del~~ `code` [Click](https://example.com)" />);
    expect(screen.getByText("both").tagName).toBe("EM");
    expect(screen.getByText("both").parentElement!.tagName).toBe("STRONG");
    expect(screen.getByText("del").tagName).toBe("DEL");
    expect(screen.getByText("code").tagName).toBe("CODE");
    const link = screen.getByText("Click") as HTMLAnchorElement;
    expect(link.href).toBe("https://example.com/");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("keeps underscores and asterisks intact inside bare URLs while formatting surrounding text", () => {
    const url = "https://example.com/a__b_c?q=*x*&y=~1";
    render(<RenderMarkdown text={`_see_ ${url} _now_`} />);
    const md = screen.getByTestId("md");
    expect(linksIn(md)).toEqual([[url, url]]);
    expect(Array.from(md.querySelectorAll("em")).map((e) => e.textContent)).toEqual(["see", "now"]);
  });

  it("wraps bare URLs in emphasis and leaves URLs inside inline code unlinked", () => {
    const url = "https://example.com/a_b";
    const { rerender } = render(<RenderMarkdown text={`see **${url}** and ~~${url}~~`} />);
    let md = screen.getByTestId("md");
    expect(linksIn(md)).toEqual([[url, url], [url, url]]);
    expect(md.querySelectorAll("strong > a")).toHaveLength(1);
    expect(md.querySelectorAll("del > a")).toHaveLength(1);

    rerender(<RenderMarkdown text={`\`${url}\` \uE0000\uE001 ${url}`} />);
    md = screen.getByTestId("md");
    expect(md.querySelector("code")).toHaveTextContent(url);
    expect(md.querySelectorAll("a")).toHaveLength(1);
  });
});
