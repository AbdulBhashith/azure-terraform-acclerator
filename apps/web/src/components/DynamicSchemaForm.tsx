import { useState } from "react";
import { HelpCircle, RotateCcw, Search, Sparkles } from "lucide-react";
import type { CatalogInputField } from "@tfai/shared";

interface DynamicSchemaFormProps {
  fields: CatalogInputField[];
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
  showValidationErrors?: boolean;
}

const GROUPS: Array<{ key: CatalogInputField["group"]; label: string }> = [
  { key: "core", label: "Core Configuration" },
  { key: "networking", label: "Networking & Private Access" },
  { key: "security", label: "Security & Identity" },
  { key: "diagnostics", label: "Diagnostics & Telemetry" }
];

function isModifiedFromDefault(field: CatalogInputField, val: unknown): boolean {
  if (val === undefined) return false;
  return JSON.stringify(val) !== JSON.stringify(field.defaultValue);
}

function formatJsonValue(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

/**
 * Extracts explicit allowed/supported literal values from field metadata or AVM descriptions
 * (e.g. `Possible values are \`Static\` and \`Dynamic\`` or `Valid options: \`Standard\`, \`Basic\``).
 */
function extractSupportedValues(field: CatalogInputField): string[] {
  if (field.options && field.options.length > 0) return field.options;
  if (field.type === "boolean") return ["true", "false"];

  const desc = field.description || "";
  if (!/possible values|valid values|allowed values|must be one of|can be either|defaults to/i.test(desc)) {
    return [];
  }
  const matches = Array.from(desc.matchAll(/`([A-Za-z0-9_.:/-]{1,40})`/g)).map((m) => m[1]);
  const filtered = matches.filter(
    (tok) => !["null", "true", "false", field.name].includes(tok.toLowerCase())
  );
  return Array.from(new Set(filtered)).slice(0, 8);
}

/**
 * Builds a clean JSON starter skeleton from Terraform `object({...})` / `map(object({...}))` types
 * so users immediately see what keys and value types are supported.
 */
function buildTemplateFromTfType(tfType?: string): Record<string, unknown> | null {
  if (!tfType) return null;
  const fieldMatches = Array.from(
    tfType.matchAll(/^\s*([a-zA-Z0-9_]+)\s*=\s*(?:optional\()?([a-zA-Z0-9_()]+)/gm)
  );
  if (fieldMatches.length === 0) {
    if (tfType.toLowerCase().startsWith("map(string)")) {
      return { key: "value" };
    }
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const [, key, rawType] of fieldMatches.slice(0, 10)) {
    const t = rawType.toLowerCase();
    if (t.startsWith("bool")) out[key] = false;
    else if (t.startsWith("number")) out[key] = 1;
    else if (t.startsWith("list") || t.startsWith("set")) out[key] = [];
    else if (t.startsWith("map") || t.startsWith("object")) out[key] = {};
    else out[key] = `<${key}>`;
  }
  return tfType.trim().toLowerCase().startsWith("map(") ? { default: out } : out;
}

function formatDefaultLabel(field: CatalogInputField): string {
  if (field.defaultValue === undefined || field.defaultValue === null) {
    return "Unset (optional)";
  }
  if (typeof field.defaultValue === "object") {
    const s = JSON.stringify(field.defaultValue);
    return s.length > 48 ? `${s.slice(0, 45)}...` : s;
  }
  return String(field.defaultValue);
}

export function DynamicSchemaForm({
  fields,
  values,
  onChange,
  showValidationErrors = false
}: DynamicSchemaFormProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "mandatory" | "optional" | "modified">("all");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [openHelp, setOpenHelp] = useState<Record<string, boolean>>({});
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({});

  const requiredCount = fields.filter((f) => f.required).length;
  const optionalCount = fields.length - requiredCount;

  const matchesFilter = (field: CatalogInputField): boolean => {
    if (filterMode === "mandatory" && !field.required) return false;
    if (filterMode === "optional" && field.required) return false;
    if (filterMode === "modified" && !isModifiedFromDefault(field, values[field.name])) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      return (
        field.name.toLowerCase().includes(q) ||
        field.label.toLowerCase().includes(q) ||
        field.description.toLowerCase().includes(q)
      );
    }
    return true;
  };

  const resetField = (field: CatalogInputField) => {
    onChange(field.name, undefined);
    setJsonDrafts((prev) => {
      const next = { ...prev };
      delete next[field.name];
      return next;
    });
  };

  return (
    <div className="studio-form-container space-y-5">
      {/* Header Summary + Filter Bar */}
      <div className="surface-inset flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">
            AVM Module Inputs ({fields.length} total):
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--accent-warm-soft)",
              color: "var(--accent-warm)"
            }}
          >
            {requiredCount} Mandatory
          </span>
          <span
            className="rounded-full border border-dashed px-2 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: "var(--border-strong)",
              color: "var(--text-secondary)"
            }}
          >
            {optionalCount} Optional
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter Terraform module inputs"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search variables..."
              className="input-material py-1 pl-8 pr-2.5 text-xs"
            />
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
            {(
              [
                ["all", "All"],
                ["mandatory", "Mandatory"],
                ["optional", "Optional"],
                ["modified", "Modified"]
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterMode(k)}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  filterMode === k
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {GROUPS.map((grp) => {
        const groupFields = fields
          .filter((f) => f.group === grp.key && matchesFilter(f))
          .sort((a, b) => Number(b.required) - Number(a.required));
        if (groupFields.length === 0) return null;

        return (
          <div key={grp.key} className="surface-inset space-y-3.5 p-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {grp.label}
              </h3>
              <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                {groupFields.length} {groupFields.length === 1 ? "variable" : "variables"}
              </span>
            </div>

            <div className="studio-fields-grid">
              {groupFields.map((field) => {
                const inputId = `field-${field.name}`;
                const hasExplicitOverride = values[field.name] !== undefined;
                const currentVal = hasExplicitOverride ? values[field.name] : field.defaultValue;
                const isModified = isModifiedFromDefault(field, values[field.name]);
                const isUntouchedOptional = !field.required && !isModified;
                const isMissingRequired =
                  field.required &&
                  (currentVal === undefined || currentVal === null || currentVal === "");
                const showError = (touched[field.name] || showValidationErrors) && isMissingRequired;

                const supportedValues = extractSupportedValues(field);
                const schemaTemplate =
                  field.type === "json" ? buildTemplateFromTfType(field.terraformType) : null;

                const cardClass = field.required
                  ? "surface-card p-3.5"
                  : isUntouchedOptional
                    ? "field-optional-muted rounded-lg p-3.5"
                    : "field-optional-edited rounded-lg p-3.5";

                const badgeBlock = (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {field.required ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--accent-warm-soft)",
                          color: "var(--accent-warm)"
                        }}
                      >
                        Required
                      </span>
                    ) : (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: isModified
                            ? "var(--accent-primary-soft)"
                            : "var(--bg-surface-subtle)",
                          color: isModified ? "var(--accent-primary)" : "var(--text-secondary)"
                        }}
                      >
                        {isModified ? "Optional · Modified" : `Optional · ${formatDefaultLabel(field)}`}
                      </span>
                    )}
                    {isModified && !field.required && (
                      <button
                        type="button"
                        onClick={() => resetField(field)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        title="Reset back to module default"
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setOpenHelp((prev) => ({ ...prev, [field.name]: !prev[field.name] }))
                      }
                      aria-expanded={Boolean(openHelp[field.name])}
                      aria-label={`Help for ${field.label}`}
                      title={field.description}
                      className="text-[var(--text-muted)] hover:text-[var(--accent-primary)]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );

                const supportedRow =
                  supportedValues.length > 0 && field.type !== "boolean" && field.type !== "select" ? (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] font-medium text-[var(--text-muted)]">
                        Supported:
                      </span>
                      {supportedValues.map((sv) => (
                        <button
                          key={sv}
                          type="button"
                          onClick={() => onChange(field.name, sv)}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                            String(currentVal ?? "") === sv
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
                          }`}
                        >
                          {sv}
                        </button>
                      ))}
                    </div>
                  ) : null;

                const helpBox = openHelp[field.name] && (
                  <div className="mt-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-[11px] text-[var(--text-secondary)]">
                    <div>
                      <strong>Variable:</strong>{" "}
                      <code className="font-mono">{field.name}</code>{" "}
                      {field.terraformType && (
                        <>
                          · <strong>Type:</strong>{" "}
                          <code className="font-mono">{field.terraformType}</code>
                        </>
                      )}
                    </div>
                    <div className="mt-1">{field.description}</div>
                    {supportedValues.length > 0 && (
                      <div className="mt-1">
                        <strong>Supported values:</strong>{" "}
                        <code className="font-mono">{supportedValues.join(", ")}</code>
                      </div>
                    )}
                  </div>
                );

                if (field.type === "boolean") {
                  return (
                    <div key={field.name} className={`${cardClass} space-y-2`}>
                      <div className="flex items-start justify-between gap-2">
                        <label
                          htmlFor={inputId}
                          className="flex cursor-pointer items-start gap-2.5 text-xs"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={Boolean(currentVal)}
                            onChange={(e) => onChange(field.name, e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0"
                          />
                          <div>
                            <div className="font-medium text-[var(--text-primary)]">
                              {field.label}
                              {field.required && (
                                <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                                  *
                                </span>
                              )}
                            </div>
                            <code className="mt-0.5 inline-block font-mono text-[10px] text-[var(--text-muted)]">
                              {field.name} (bool: true | false)
                            </code>
                          </div>
                        </label>
                        {badgeBlock}
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {field.description}
                      </p>
                      {helpBox}
                    </div>
                  );
                }

                if (field.type === "select" && field.options) {
                  return (
                    <div key={field.name} className={`${cardClass} space-y-1.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <label
                          htmlFor={inputId}
                          className="text-xs font-medium text-[var(--text-primary)]"
                        >
                          {field.label}
                          {field.required && (
                            <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                              *
                            </span>
                          )}
                        </label>
                        {badgeBlock}
                      </div>
                      <select
                        id={inputId}
                        aria-invalid={showError || undefined}
                        value={String(currentVal ?? "")}
                        onBlur={() => setTouched((p) => ({ ...p, [field.name]: true }))}
                        onChange={(e) => onChange(field.name, e.target.value)}
                        className="input-material w-full"
                      >
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        Supported: <code className="font-mono">{field.options.join(" · ")}</code>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {field.description}
                      </p>
                      {showError && (
                        <p className="text-[11px]" style={{ color: "var(--accent-danger)" }}>
                          This required Terraform input must have a valid selection.
                        </p>
                      )}
                      {helpBox}
                    </div>
                  );
                }

                if (field.type === "string_array") {
                  const joined = Array.isArray(currentVal)
                    ? currentVal.join(", ")
                    : String(currentVal ?? "");
                  return (
                    <div key={field.name} className={`${cardClass} space-y-1.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <label
                          htmlFor={inputId}
                          className="text-xs font-medium text-[var(--text-primary)]"
                        >
                          {field.label}
                          {field.required && (
                            <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                              *
                            </span>
                          )}
                        </label>
                        {badgeBlock}
                      </div>
                      <input
                        id={inputId}
                        aria-invalid={showError || undefined}
                        value={joined}
                        placeholder="Comma-separated list (e.g. item1, item2)"
                        onBlur={() => setTouched((p) => ({ ...p, [field.name]: true }))}
                        onChange={(e) =>
                          onChange(
                            field.name,
                            e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="input-material w-full font-mono"
                      />
                      {supportedRow}
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        <code className="mr-1 font-mono text-[10px] text-[var(--text-muted)]">
                          {field.name} ({field.terraformType || "list(string)"}):
                        </code>
                        {field.description}
                      </p>
                      {helpBox}
                    </div>
                  );
                }

                if (field.type === "json") {
                  const textVal =
                    jsonDrafts[field.name] !== undefined
                      ? jsonDrafts[field.name]
                      : formatJsonValue(currentVal);
                  return (
                    <div key={field.name} className={`${cardClass} space-y-1.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <label
                          htmlFor={inputId}
                          className="text-xs font-medium text-[var(--text-primary)]"
                        >
                          {field.label}
                          {field.required && (
                            <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                              *
                            </span>
                          )}
                        </label>
                        {badgeBlock}
                      </div>

                      {schemaTemplate && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--bg-surface-subtle)] px-2 py-1 text-[10px]">
                          <span className="truncate font-mono text-[var(--text-secondary)]">
                            Schema keys:{" "}
                            {Object.keys(
                              (schemaTemplate.default as Record<string, unknown>) ?? schemaTemplate
                            ).join(", ")}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const pretty = JSON.stringify(schemaTemplate, null, 2);
                              setJsonDrafts((prev) => ({ ...prev, [field.name]: pretty }));
                              onChange(field.name, schemaTemplate);
                            }}
                            className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent-primary)] hover:underline"
                          >
                            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                            Insert template
                          </button>
                        </div>
                      )}

                      <textarea
                        id={inputId}
                        rows={2}
                        value={textVal}
                        placeholder={
                          schemaTemplate
                            ? JSON.stringify(schemaTemplate)
                            : 'Optional JSON / HCL map (e.g. { "key": "value" })'
                        }
                        onBlur={() => setTouched((p) => ({ ...p, [field.name]: true }))}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setJsonDrafts((prev) => ({ ...prev, [field.name]: raw }));
                          if (!raw.trim()) {
                            onChange(field.name, undefined);
                            return;
                          }
                          try {
                            onChange(field.name, JSON.parse(raw));
                          } catch {
                            onChange(field.name, raw);
                          }
                        }}
                        className="input-material w-full font-mono text-[11px]"
                      />
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        <code className="mr-1 font-mono text-[10px] text-[var(--text-muted)]">
                          {field.name}:
                        </code>
                        {field.description}
                      </p>
                      {helpBox}
                    </div>
                  );
                }

                return (
                  <div key={field.name} className={`${cardClass} space-y-1.5`}>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <label
                        htmlFor={inputId}
                        className="text-xs font-medium text-[var(--text-primary)]"
                      >
                        {field.label}
                        {field.required && (
                          <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                            *
                          </span>
                        )}
                      </label>
                      {badgeBlock}
                    </div>
                    <input
                      id={inputId}
                      aria-invalid={showError || undefined}
                      type={field.type === "number" ? "number" : "text"}
                      value={currentVal === undefined || currentVal === null ? "" : String(currentVal)}
                      placeholder={
                        supportedValues.length > 0
                          ? `Supported: ${supportedValues.slice(0, 3).join(", ")}`
                          : field.type === "number"
                            ? "Optional numeric value"
                            : "Optional value (leave blank to omit)"
                      }
                      onBlur={() => setTouched((p) => ({ ...p, [field.name]: true }))}
                      onChange={(e) =>
                        onChange(
                          field.name,
                          e.target.value === ""
                            ? undefined
                            : field.type === "number"
                              ? Number(e.target.value)
                              : e.target.value
                        )
                      }
                      className="input-material w-full"
                    />
                    {supportedRow}
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      <code className="mr-1 font-mono text-[10px] text-[var(--text-muted)]">
                        {field.name} ({field.terraformType || field.type}):
                      </code>
                      {field.description}
                    </p>
                    {showError && (
                      <p className="text-[11px]" style={{ color: "var(--accent-danger)" }}>
                        This mandatory Terraform input requires a valid value.
                      </p>
                    )}
                    {helpBox}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
