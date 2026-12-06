export type Fact = {
  status: "DETECTED" | "AMBIGUOUS" | "UNKNOWN";
  values: string[];
  evidence: string[];
};
export type ProjectProfile = { facts: Record<string, Fact>; checks: Check[] };
export type Check = { id: string; cwd: string; command: string[]; phase: "quick" | "full" };
export type Boundary = { from: string; forbid: string };
export type Architecture = { roots: string[]; boundaries: Boundary[]; cycles: boolean };
export type Contracts = {
  generatedFiles?: string[];
  generator?: { command: string[]; inputs: string[]; cwd?: string };
  schema?: string;
  baseSchema?: string;
};
export type Config = { version: 1; checks: Check[]; architecture: Architecture; contracts?: Contracts };
export type Finding = { rule: string; file: string; subject: string; message: string };
export type Analysis = { findings: Finding[]; limitations: string[] };
