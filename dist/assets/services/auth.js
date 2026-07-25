import { supabase } from './supabase.js';
export async function submitAuth(input) {
    const { mode, email, password, passwordConfirm, displayName } = input;
    if (mode === 'recover') {
        if (password.length < 8 || password !== passwordConfirm)
            throw new Error('Passwords must match and contain at least 8 characters.');
        const { error } = await supabase.auth.updateUser({ password });
        if (error)
            throw error;
        return 'Password updated.';
    }
    if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${window.location.origin}/?reset=1`,
        });
        if (error)
            throw error;
        return 'Password recovery email sent.';
    }
    if (mode === 'signup') {
        if (password.length < 8 || password !== passwordConfirm)
            throw new Error('Passwords must match and contain at least 8 characters.');
        const { error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                emailRedirectTo: `${window.location.origin}/auth/callback`,
                data: { display_name: displayName?.trim() || undefined },
            },
        });
        if (error)
            throw error;
        return 'Account created. Check your email if confirmation is required.';
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error)
        throw error;
    return 'Signed in.';
}
export async function sendMagicLink(email) {
    const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error)
        throw error;
    return 'Secure sign-in link sent.';
}
//# sourceMappingURL=auth.js.map