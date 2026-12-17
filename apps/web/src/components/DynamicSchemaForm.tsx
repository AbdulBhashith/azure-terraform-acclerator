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
    <div className="space-y-5">
      {GROUPS.map((grp) => {
        const groupFields = fields.filter((f) => f.group === grp.key);
        if (groupFields.length === 0) return null;

        return (
          <div key={grp.key} className="space-y-2.5">
            <h3
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              {grp.label}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {groupFields.map((field) => {
                const inputId = `field-${field.name}`;
                const currentVal =
                  values[field.name] !== undefined ? values[field.name] : field.defaultValue;

                if (field.type === "boolean") {
                  return (
                    <label
                      key={field.name}
                      htmlFor={inputId}
                      className="surface-inset flex cursor-pointer items-start gap-2.5 p-3 text-xs"
                    >
                      <input
                        id={inputId}
                        type="checkbox"
                        checked={Boolean(currentVal)}
                        onChange={(e) => onChange(field.name, e.target.checked)}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                          {field.label}
                          {field.required && (
                            <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                              *
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {field.description}
                        </div>
                      </div>
                    </label>
                  );
                }

                if (field.type === "select" && field.options) {
                  return (
                    <div key={field.name}>
                      <label
                        htmlFor={inputId}
                        className="block text-xs font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {field.label}
                        {field.required && (
                          <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                            *
                          </span>
                        )}
                      </label>
                      <select
                        id={inputId}
                        value={String(currentVal ?? "")}
                        onChange={(e) => onChange(field.name, e.target.value)}
                        className="input-material mt-1 w-full"
                      >
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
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
                    <div key={field.name}>
                      <label
                        htmlFor={inputId}
                        className="block text-xs font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {field.label}
                        {field.required && (
                          <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                            *
                          </span>
                        )}
                      </label>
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
                        className="input-material mt-1 w-full font-mono"
                      />
                      <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {field.description}
                      </p>
                    </div>
                  );
                }

                return (
                  <div key={field.name}>
                    <label
                      htmlFor={inputId}
                      className="block text-xs font-medium"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {field.label}
                      {field.required && (
                        <span className="ml-1" style={{ color: "var(--accent-warm)" }}>
                          *
                        </span>
                      )}
                    </label>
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
                      className="input-material mt-1 w-full"
                    />
                    <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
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
