// Filters and column sorting for a client's task list, matching the filters on the Tasks page.
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { taskFrequency } from "@/components/app/utils";
import { ALL_ADMIN_STATUSES, type ApiTask } from "@/lib/api";

export type TaskSortKey =
  | "title" | "taskType" | "frequency" | "assignee" | "support" | "clientStatus" | "adminStatus" | "periodEnd" | "dueDate";

const SORT_VALUE: Record<TaskSortKey, (t: ApiTask) => string> = {
  title:        (t) => t.title ?? "",
  taskType:     (t) => t.taskType ?? "",
  frequency:    (t) => { const f = taskFrequency(t); return f === "—" ? "" : f.toLowerCase(); },
  assignee:     (t) => t.assignedToName ?? "",
  support:      (t) => t.supportAssignedToName ?? "",
  clientStatus: (t) => (t.status === "complete" ? "Submitted" : "Pending"),
  adminStatus:  (t) => t.adminStatus ?? "",
  periodEnd:    (t) => t.periodEnd ?? "",
  dueDate:      (t) => t.dueDate ?? "",
};

const EMPTY = {
  q: "", adminStatus: "", taskType: "", frequency: "", assignee: "", support: "",
  periodFrom: "", periodTo: "", dueFrom: "", dueTo: "",
};

const unique = (values: (string | null | undefined)[]) =>
  Array.from(new Set(values.filter((v): v is string => !!v && v !== "—"))).sort();

export function useTaskFilterSort(tasks: ApiTask[], teamNames: string[]) {
  const [f, setF] = useState(EMPTY);
  const [sort, setSort] = useState<{ key: TaskSortKey; dir: 1 | -1 } | null>(null);
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setF((prev) => ({ ...prev, [key]: e.target.value }));

  const day = (s?: string | null) => (s ? s.slice(0, 10) : "");
  const inRange = (value: string, from: string, to: string) =>
    (!from || (!!value && value >= from)) && (!to || (!!value && value <= to));

  const filtered = tasks.filter((t) =>
    (!f.q || (t.title ?? "").toLowerCase().includes(f.q.toLowerCase())) &&
    (!f.adminStatus || t.adminStatus === f.adminStatus) &&
    (!f.taskType || t.taskType === f.taskType) &&
    (!f.frequency || taskFrequency(t) === f.frequency) &&
    (!f.assignee || t.assignedToName === f.assignee) &&
    (!f.support || t.supportAssignedToName === f.support) &&
    inRange(day(t.periodEnd), f.periodFrom, f.periodTo) &&
    inRange(day(t.dueDate), f.dueFrom, f.dueTo));

  // Blank values go last in either direction.
  const rows = !sort ? filtered : [...filtered].sort((a, b) => {
    const x = SORT_VALUE[sort.key](a), y = SORT_VALUE[sort.key](b);
    if (!x || !y) return x === y ? 0 : x ? -1 : 1;
    return x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" }) * sort.dir;
  });

  const header = (key: TaskSortKey, label: string, className = "px-2") => (
    <th className={`text-left py-2 ${className}`} aria-sort={sort?.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="inline-flex items-center gap-1 uppercase font-medium text-left hover:text-foreground"
        onClick={() => setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null))}>
        {label}
        {sort?.key === key && (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  );

  const select = (key: keyof typeof EMPTY, label: string, options: string[]) => (
    <select aria-label={label} value={f[key]} onChange={set(key)}
      className="h-9 text-sm border border-border rounded-md px-2 bg-background text-foreground">
      <option value="">{label}</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  const range = (label: string, from: keyof typeof EMPTY, to: keyof typeof EMPTY) => (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      <span>{label}</span>
      <Input type="date" aria-label={`${label} from`} value={f[from]} onChange={set(from)} className="h-9 w-[140px]" />
      <span>to</span>
      <Input type="date" aria-label={`${label} to`} value={f[to]} onChange={set(to)} className="h-9 w-[140px]" />
    </div>
  );

  const active = Object.values(f).some(Boolean);
  const controls = (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-border">
      <Input placeholder="Search tasks…" aria-label="Search tasks" value={f.q} onChange={set("q")} className="h-9 w-[180px]" />
      {select("adminStatus", "All admin statuses", unique([...ALL_ADMIN_STATUSES, ...tasks.map((t) => t.adminStatus)]))}
      {select("taskType", "All task types", unique(tasks.map((t) => t.taskType)))}
      {select("frequency", "All frequencies", unique(tasks.map(taskFrequency)))}
      {select("assignee", "All processing team", teamNames)}
      {select("support", "All support team", teamNames)}
      {range("Period end", "periodFrom", "periodTo")}
      {range("Due date", "dueFrom", "dueTo")}
      {active && <button type="button" className="text-xs text-primary hover:underline" onClick={() => setF(EMPTY)}>Clear filters</button>}
    </div>
  );

  return { rows, controls, header, filtered: active };
}
