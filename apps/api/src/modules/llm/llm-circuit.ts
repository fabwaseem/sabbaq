export const LLM_CIRCUIT_FAILURES = 3;
export const LLM_CIRCUIT_OPEN_MS = 60_000;

export class LlmCircuit {
  private consecutiveFailures = 0;
  private circuit: "closed" | "open" | "half_open" = "closed";
  private openUntil = 0;
  now = () => Date.now();

  constructor(
    private readonly log: { warn: (message: string) => void; log: (message: string) => void },
    private readonly label: string,
  ) {}

  /** True while the breaker is open. Does not move it to half-open. */
  isOpen(): boolean {
    return this.circuit === "open" && this.now() < this.openUntil;
  }

  blocking(): boolean {
    if (this.circuit !== "open") return false;
    if (this.now() >= this.openUntil) {
      this.circuit = "half_open";
      return false;
    }
    return true;
  }

  failure(): void {
    if (this.circuit === "half_open") {
      this.trip();
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= LLM_CIRCUIT_FAILURES) this.trip();
  }

  success(): void {
    const wasDown = this.circuit !== "closed";
    this.consecutiveFailures = 0;
    this.circuit = "closed";
    this.openUntil = 0;
    if (wasDown) this.log.log(`${this.label} circuit closed`);
  }

  private trip(): void {
    this.consecutiveFailures = 0;
    this.circuit = "open";
    this.openUntil = this.now() + LLM_CIRCUIT_OPEN_MS;
    this.log.warn(`${this.label} circuit open for ${LLM_CIRCUIT_OPEN_MS / 1000}s`);
  }
}
