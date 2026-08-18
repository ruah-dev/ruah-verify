/**
 * A user-facing error: bad input, missing file, malformed criteria.
 * The CLI maps UserError to exit code 1; everything else is exit code 2.
 */
export class UserError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "UserError";
	}
}
