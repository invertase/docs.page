import { RiHashtag } from "@remixicon/react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

export type HeadingTag = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

export type HeadingTagProps = ComponentProps<HeadingTag> & {
  id?: string;
  type: HeadingTag;
  node?: unknown;
};

const styles = {
  h1: "text-3xl md:text-4xl",
  h2: "text-2xl pt-5",
  h3: "text-xl pt-4",
  h4: "text-lg pt-3",
  h5: "text-base pt-3",
  h6: "text-sm pt-2",
} satisfies Record<HeadingTag, string>;

export function Heading(props: HeadingTagProps) {
  const { node, id, type, className, ...other } = props;
  const Tag = type;

  return (
    <div
      className={cn(
        "group relative flex items-center gap-3 font-heading font-semibold tracking-tight text-balance text-foreground",
        styles[type],
        // Raw FA icons in markdown headings inherit the heading font size (huge).
        "[&_i.fa-solid]:text-[0.7em] [&_i.fa-brands]:text-[0.7em] [&_i]:leading-none",
        // text-decoration skips ::before glyphs; border-b spans icon + label.
        "[&_a]:inline-flex [&_a]:items-center [&_a]:gap-1.5",
        "[&_a]:border-b [&_a]:border-primary [&_a]:no-underline!",
        // Inline code chips are light-weight in body text; match the heading weight here.
        "[&_code]:[font-weight:inherit]",
      )}
    >
      <span id={id} data-heading="true" className="absolute -mt-36 pt-36" />
      <Tag
        {...other}
        className={cn(className, id && "cursor-pointer")}
        onClick={() => {
          if (id) {
            window.location.href = `#${id}`;
          }
        }}
      />
      {id ? (
        <Button variant="outline" size="icon" asChild>
          <a
            href={`#${id}`}
            className="opacity-0 group-hover:opacity-70 transition-opacity"
          >
            <RiHashtag />
          </a>
        </Button>
      ) : null}
    </div>
  );
}
