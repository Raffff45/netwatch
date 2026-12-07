export type Kind = 'tcp' | 'http' | 'https';
export interface Target { id: string; name: string; host: string; port: number; kind: Kind }
export interface Probe { up: boolean; ms: number | null; at: number }
