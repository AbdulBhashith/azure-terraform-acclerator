import type { CatalogInputField } from "@tfai/shared";

interface DynamicSchemaFormProps {
  fields: CatalogInputField[];
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
}

const GROUPS: Array<{ key: CatalogInputField["group"]; label: string }> = [
  { key: "core", label: "Core Configuration" },
  { key: "networking", label: "Networking & Private Access" },
  { key: "security", label: "Security & Identity" },
  { key: "diagnostics", label: "Diagnostics & Telemetry" }
];

export function DynamicSchemaForm({ fields, values, onChange }: DynamicSchemaFormProps) {
  return (
    <div className="studio-form-container space-y-6">
      {GROUPS.map((grp) => {
        const groupFields = fields.filter((f) => f.group === grp.key);
        if (groupFields.length === 0) return null;

        return (
          <div
            key={grp.key}
            className="surface-inset space-y-3.5 p-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {grp.label}
              </h3>
              <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                {groupFields.length} {groupFields.length === 1 ? "property" : "properties"}
              </span>
            </div>

            <div className="studio-fields-grid">
              {groupFields.map((field) => {
                const inputId = `field-${field.name}`;
                const currentVal =
                  values[field.name] !== undefined ? values[field.name] : field.defaultValue;

                if (field.type === "boolean") {
                  return (
                    <label
                      key={field.name}
                      htmlFor={inputId}
                      className="surface-card flex cursor-pointer items-start gap-3 p-3.5 text-xs transition hover:border-[var(--border-strong)]"
                    >
                      <input
                        id={inputId}
                        type="checkbox"
                        checked={Boolean(currentVal)}
                        onChange={(e) => onChange(field.name, e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--text-primary)]">
                          <span>{field.label}</span>
                          {field.required && (
                            <span style={{ color: "var(--accent-warm)" }}>*</span>
                          )}
                          <code className="rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            {field.name}
                          </code>
                        </div>
                        <div className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                          {field.description}
                        </div>
                      </div>
                    </label>
                  );
                }

                if (field.type === "select" && field.options) {
                  return (
                    <div key={field.name} className="space-y-1.5">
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
                        <code className="font-mono text-[10px] text-[var(--text-muted)]">
                          {field.name}
                        </code>
                      </div>
                      <select
                        id={inputId}
                        value={String(currentVal ?? "")}
                        onChange={(e) => onChange(field.name, e.target.value)}
                        className="input-material w-full"
                      >
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {field.description}
                      </p>
                    </div>
                  );
                }

                if (field.type === "string_array") {
                  const joined = Array.isArray(currentVal)
                    ? currentVal.join(", ")
                    : String(currentVal ?? "");
                  return (
                    <div key={field.name} className="space-y-1.5">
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
                        <code className="font-mono text-[10px] text-[var(--text-muted)]">
                          {field.name}
                        </code>
                      </div>
                      <input
                        id={inputId}
                        value={joined}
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
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {field.description}
                      </p>
                    </div>
                  );
                }

                return (
                  <div key={field.name} className="space-y-1.5">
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
                      <code className="font-mono text-[10px] text-[var(--text-muted)]">
                        {field.name}
                      </code>
                    </div>
                    <input
                      id={inputId}
                      type={field.type === "number" ? "number" : "text"}
                      value={String(currentVal ?? "")}
                      onChange={(e) =>
                        onChange(
                          field.name,
                          field.type === "number" ? Number(e.target.value) : e.target.value
                        )
                      }
                      className="input-material w-full"
                    />
                    <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {field.description}
                    </p>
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
