import type { ComponentType } from "react";
import type { OutputKind } from "@/lib/prompt-detail/types";
import { CodeOutput } from "./code-output";
import { ImageOutput } from "./image-output";
import { TextOutput } from "./text-output";
import type { OutputProps } from "./types";
import { WebsiteOutput } from "./website-output";

/** One renderer per output kind. A new kind is a new file and one line here. */
export const outputRenderers: Record<OutputKind, ComponentType<OutputProps>> = {
  text: TextOutput,
  code: CodeOutput,
  image: ImageOutput,
  website: WebsiteOutput,
};

export const outputKindLabel: Record<OutputKind, string> = {
  text: "Text output",
  code: "Code output",
  image: "Image output",
  website: "Website",
};
