/** The sign-in check's answer means nobody is signed in, not that the check itself failed. */
export function isSignedOut(error: { name?: string; code?: string }): boolean {
  return error.name === "AuthSessionMissingError" || error.code === "refresh_token_not_found" || error.code === "user_not_found";
}
