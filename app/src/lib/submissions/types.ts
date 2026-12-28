export const ALL_TRACKS = [
  "opencv",
  "micropython",
  "embedded_c",
  "simulation",
  "cad",
] as const;

export type Track = (typeof ALL_TRACKS)[number];

export type SubmissionStatus =
  "awaiting_upload" | "queued" | "running" | "graded" | "tle" | "rle" | "error";

export type SubmissionInputMode = "inline" | "file";

export interface ProblemDoc {
  id: string;
  title: string;
  track: Track;
  description: string;
  starterCode: string;
  inputModes: SubmissionInputMode[];
  allowedExtensions: string[];
  maxFileBytes: number;
  maxInlineBytes: number;
  timeLimitSec: number;
  memoryLimitMb: number;
  cpuLimit: number;
  cooldownSec: number;
  maxScore: number;
  opensAt: string | null;
  closesAt: string | null;
  isPublished: boolean;
  harnessId: string;
  rubricNotes: string;
  updatedAt: string;
  updatedBy: string;
}

export type PublicProblem = Omit<ProblemDoc, "harnessId" | "rubricNotes">;

export interface CadViewerProps {
  url: string;
  format: "stl" | "obj" | "glb";
  filename: string;
}

export const BROWSER_PREVIEW_FORMATS = new Set(["stl", "obj", "glb"]);

export const DEFAULT_ALLOWED_EXTENSIONS: Record<Track, string[]> = {
  opencv: ["py", "zip"],
  micropython: ["py", "zip"],
  embedded_c: ["c", "cpp", "h", "ino", "zip"],
  simulation: ["py", "c", "cpp", "zip"],
  cad: ["stl", "sldprt", "sldasm", "f3d", "f3z", "zip"],
};
