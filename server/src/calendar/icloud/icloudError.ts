/** A failure of the sync whose text the owner may read. It names no event. */
export class ICloudError extends Error {
  /** `apiErrorHandler` sends the text, because the code here wrote it. */
  readonly expose = true;

  constructor(
    message: string,
    /** The HTTP status that OrgMe answers. */
    readonly status: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ICloudError";
  }
}
