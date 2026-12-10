"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_PROFILE, LEVELS, type Level, type Profile } from "@/lib/profile";

const LANGUAGES = ["English", "Español", "Português", "Français", "Deutsch", "Italiano", "Türkçe", "हिन्दी", "Bahasa Indonesia", "中文", "العربية"];

export function ProfileSheet({ initial, onSave, onClose }: { initial: Profile | null; onSave: (p: Profile) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [level, setLevel] = useState<Level>(initial?.level ?? DEFAULT_PROFILE.level);
  const [language, setLanguage] = useState(initial?.language ?? DEFAULT_PROFILE.language);
  const custom = !LANGUAGES.includes(language);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-ink bg-plate p-0 text-ink shadow-[6px_6px_0_0_var(--color-lens)] backdrop:bg-ink/40"
      aria-labelledby="profile-title"
    >
      <form
        method="dialog"
        className="p-6"
        onSubmit={() => onSave({ level, language: language.trim() || "English" })}
      >
        <h2 id="profile-title" className="font-display text-2xl font-semibold tracking-tight">Tune the tutor to you</h2>
        <p className="mt-1 text-sm text-graphite">Saved in this browser only. Change it any time.</p>

        <fieldset className="mt-5">
          <legend className="etch">Where are you with Python?</legend>
          <div className="mt-2 grid gap-2">
            {(Object.keys(LEVELS) as Level[]).map((k) => (
              <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 ${level === k ? "border-ink bg-lens-wash" : "border-rule hover:border-ink-2"}`}>
                <input type="radio" name="level" value={k} checked={level === k} onChange={() => setLevel(k)} className="mt-1 accent-ink" />
                <span>
                  <span className="font-medium">{LEVELS[k].label}</span>
                  <span className="block text-sm text-graphite">{LEVELS[k].detail}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-5">
          <label htmlFor="lang" className="etch">Tutor answers in</label>
          <div className="mt-2 flex gap-2">
            <select
              id="lang"
              value={custom ? "other" : language}
              onChange={(e) => setLanguage(e.target.value === "other" ? "" : e.target.value)}
              className="rounded-md border border-rule bg-plate px-2.5 py-2"
            >
              {LANGUAGES.map((l) => (
                <option key={l}>{l}</option>
              ))}
              <option value="other">Another language…</option>
            </select>
            {custom && (
              <input
                autoFocus
                aria-label="Language name"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="e.g. Català"
                maxLength={40}
                className="min-w-0 flex-1 rounded-md border border-rule bg-plate px-2.5 py-2"
              />
            )}
          </div>
          <p className="mt-1.5 text-xs text-graphite">Code, variable names and Python errors stay as they are.</p>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => ref.current?.close()} className="rounded-md px-3 py-2 text-sm text-graphite hover:text-ink">
            Not now
          </button>
          <button className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-plate">Save</button>
        </div>
      </form>
    </dialog>
  );
}
