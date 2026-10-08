/** Dynamic lookup so Next does not inline the value at image build time. */
export function env(name: string): string | undefined {
  return process.env[name];
}
