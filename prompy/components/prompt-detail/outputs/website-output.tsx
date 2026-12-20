"use client";

import { MarkdownView } from "@/components/markdown-view";
import { useState } from "react";
import { Globe, MonitorPlay, X } from "lucide-react";
import { OutputImage } from "./output-image";
import type { OutputProps } from "./types";

/**
 * A website or app the prompt produced: its screenshot, or a site card with
 * the site's icon. A live preview loads only when asked, in a sandboxed frame
 * (scripts only: no same-origin access, forms, popups or top navigation).
 */
export function WebsiteOutput({ example }: OutputProps) {
  const [live, setLive] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);
  const { visitUrl, site } = example;

  return (
    <div className="website-output">
      <div className="browser-frame">
        <div className="browser-bar" aria-hidden="true">
          <span />
          <span />
          <span />
          <em>{site?.host ?? "Website"}</em>
        </div>
        <div className="browser-view">
          {live && visitUrl ? (
            <iframe
              src={visitUrl}
              title={`Live preview of ${site?.host ?? "the output"}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              loading="lazy"
            />
          ) : example.imageUrl ? (
            <OutputImage src={example.imageUrl} alt={`Screenshot of ${site?.host ?? "the output"}`} />
          ) : (
            <div className="site-card">
              {site && !iconFailed ? (
                <img
                  src={site.iconUrl}
                  alt=""
                  width={48}
                  height={48}
                  referrerPolicy="no-referrer"
                  onError={() => setIconFailed(true)}
                />
              ) : (
                <Globe size={44} aria-hidden="true" />
              )}
              <b>{site?.host ?? "Website output"}</b>
              <span>No screenshot saved for this example.</span>
            </div>
          )}
        </div>
      </div>
      {visitUrl && (
        <div className="website-actions">
          <button type="button" className="button button-outline" onClick={() => setLive(!live)}>
            {live ? <X size={15} /> : <MonitorPlay size={15} />}
            {live ? "Close live preview" : "Live preview"}
          </button>
          {live && (
            <small>Some sites block previews inside other pages. Use Visit output if it stays blank.</small>
          )}
        </div>
      )}
      {example.output.trim() && (
        <div className="example-text example-rich website-notes">
          <MarkdownView text={example.output} className="md-view" />
        </div>
      )}
    </div>
  );
}
