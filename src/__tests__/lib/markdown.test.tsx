import { render, screen } from "@testing-library/react";
import { renderMarkdown } from "@/lib/markdown";

function RenderMarkdown({ text }: { text: string }) {
  return <span data-testid="md">{renderMarkdown(text)}</span>;
}

describe("renderMarkdown", () => {
  it("renders plain text unchanged", () => {
    render(<RenderMarkdown text="Hello world" />);
    expect(screen.getByTestId("md")).toHaveTextContent("Hello world");
  });

  it("renders bold text", () => {
    render(<RenderMarkdown text="**bold text**" />);
    const strong = screen.getByText("bold text");
    expect(strong.tagName).toBe("STRONG");
  });

  it("renders italic text", () => {
    render(<RenderMarkdown text="*italic text*" />);
    const em = screen.getByText("italic text");
    expect(em.tagName).toBe("EM");
  });

  it("renders strikethrough text", () => {
    render(<RenderMarkdown text="~~deleted~~" />);
    const del = screen.getByText("deleted");
    expect(del.tagName).toBe("DEL");
  });

  it("renders inline code", () => {
    render(<RenderMarkdown text="`some code`" />);
    const code = screen.getByText("some code");
    expect(code.tagName).toBe("CODE");
  });

  it("renders markdown links", () => {
    render(<RenderMarkdown text="[Click me](https://example.com)" />);
    const link = screen.getByText("Click me") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.href).toBe("https://example.com/");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("auto-links URLs", () => {
    render(<RenderMarkdown text="Visit https://example.com today" />);
    const link = screen.getByText("https://example.com") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.target).toBe("_blank");
  });

  describe("bare URLs with emphasis characters", () => {
    const linksIn = (el: HTMLElement) =>
      Array.from(el.querySelectorAll("a")).map((a) => [a.getAttribute("href"), a.textContent]);

    it("keeps single underscores inside the link", () => {
      const url = "https://example.com/my_long_file_name.pdf";
      render(<RenderMarkdown text={`Read ${url} later`} />);
      const md = screen.getByTestId("md");
      expect(linksIn(md)).toEqual([[url, url]]);
      expect(md.querySelector("em")).toBeNull();
      expect(md).toHaveTextContent(`Read ${url} later`);
    });

    it("keeps double underscores and asterisks inside the link", () => {
      const url = "https://example.com/a__b__c?q=*x*&y=~1";
      render(<RenderMarkdown text={url} />);
      const md = screen.getByTestId("md");
      expect(linksIn(md)).toEqual([[url, url]]);
      expect(md.querySelector("strong, em")).toBeNull();
    });

    it("still italicises text around a URL", () => {
      render(<RenderMarkdown text="_see_ https://example.com/a_b _now_" />);
      const md = screen.getByTestId("md");
      expect(linksIn(md)).toEqual([["https://example.com/a_b", "https://example.com/a_b"]]);
      expect(Array.from(md.querySelectorAll("em")).map((e) => e.textContent)).toEqual([
        "see",
        "now",
      ]);
    });

    it.each([
      ["**", "STRONG"],
      ["__", "STRONG"],
      ["*", "EM"],
      ["_", "EM"],
      ["~~", "DEL"],
    ])("lets %s wrap a whole URL", (delim, tag) => {
      const url = "https://example.com/a_b";
      render(<RenderMarkdown text={`see ${delim}${url}${delim} now`} />);
      const md = screen.getByTestId("md");
      expect(linksIn(md)).toEqual([[url, url]]);
      expect(md.querySelector("a")!.parentElement!.tagName).toBe(tag);
      expect(md.textContent).toBe(`see ${url} now`);
    });

    it("leaves URLs inside inline code as code", () => {
      render(<RenderMarkdown text="`https://example.com/a_b_c`" />);
      const md = screen.getByTestId("md");
      expect(md.querySelector("a")).toBeNull();
      expect(md.querySelector("code")).toHaveTextContent("https://example.com/a_b_c");
    });
  });

  it("handles mixed markdown", () => {
    render(<RenderMarkdown text="**bold** and *italic*" />);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
  });

  it("ignores placeholder characters typed into the text", () => {
    render(<RenderMarkdown text={"0 https://example.com"} />);
    const md = screen.getByTestId("md");
    expect(md.querySelectorAll("a")).toHaveLength(1);
    expect(md.textContent).toBe("0 https://example.com");
  });

  it("nests emphasis", () => {
    render(<RenderMarkdown text="**bold _both_**" />);
    const md = screen.getByTestId("md");
    expect(screen.getByText("both").tagName).toBe("EM");
    expect(screen.getByText("both").parentElement!.tagName).toBe("STRONG");
    expect(md.textContent).toBe("bold both");
  });
});
