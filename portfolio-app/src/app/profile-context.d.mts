export type ProfileContext = Record<string, string | number>;
export function fill(template: string, ctx: ProfileContext): string;
export function isConfirmed(grad: { status: string }): boolean;
export function isEnrolled(grad: { status: string }): boolean;
export function buildContext(profile: unknown, oss: { prs: number; libs: number }): ProfileContext;
export function checkClaims(profile: unknown, oss: { prs: number; libs: number }): string[];
export function numberWord(n: number): string;
export function resolveClaims(profile: unknown, oss: { prs: number; libs: number }): { mergedPRs: number; libraries: number };
