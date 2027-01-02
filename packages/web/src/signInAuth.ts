export interface SignInAuth {
  login(name: string, password: string): Promise<void>;
}

let provided: SignInAuth | null = null;

export function provideSignInAuth(auth: SignInAuth): void {
  provided = auth;
}

export function signInAuth(): SignInAuth {
  if (provided === null) throw new Error("no sign-in store in this bundle");
  return provided;
}
