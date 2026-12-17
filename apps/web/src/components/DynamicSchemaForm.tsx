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
          <div key={grp.key} className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {grp.label}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {groupFields.map((field) => {
                const currentVal =
                  values[field.name] !== undefined ? values[field.name] : field.defaultValue;

                if (field.type === "boolean") {
                  return (
                    <label
                      key={field.name}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(currentVal)}
                        onChange={(e) => onChange(field.name, e.target.checked)}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-medium text-white">
                          {field.label}
                          {field.required && <span className="ml-1 text-amber-400">*</span>}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{field.description}</div>
                      </div>
                    </label>
                  );
                }

                if (field.type === "select" && field.options) {
                  return (
                    <div key={field.name}>
                      <label className="block text-xs font-medium text-slate-300">
                        {field.label}
                        {field.required && <span className="ml-1 text-amber-400">*</span>}
                      </label>
                      <select
                        value={String(currentVal ?? "")}
                        onChange={(e) => onChange(field.name, e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                      >
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px] text-slate-500">{field.description}</p>
                    </div>
                  );
                }

                if (field.type === "string_array") {
                  const joined = Array.isArray(currentVal)
                    ? currentVal.join(", ")
                    : String(currentVal ?? "");
                  return (
                    <div key={field.name}>
                      <label className="block text-xs font-medium text-slate-300">
                        {field.label}
                        {field.required && <span className="ml-1 text-amber-400">*</span>}
                      </label>
                      <input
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
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">{field.description}</p>
                    </div>
                  );
                }

                return (
                  <div key={field.name}>
                    <label className="block text-xs font-medium text-slate-300">
                      {field.label}
                      {field.required && <span className="ml-1 text-amber-400">*</span>}
                    </label>
                    <input
                      type={field.type === "number" ? "number" : "text"}
                      value={String(currentVal ?? "")}
                      onChange={(e) =>
                        onChange(
                          field.name,
                          field.type === "number" ? Number(e.target.value) : e.target.value
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">{field.description}</p>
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
