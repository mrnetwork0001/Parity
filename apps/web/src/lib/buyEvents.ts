/** Opens the "Buy a live quote" overlay from anywhere in the console. */
export const BUY_EVENT = "parity:buy";

export function openBuy(): void {
  window.dispatchEvent(new Event(BUY_EVENT));
}
