import { signupUser, loginUser } from '../services/authService.js';

export async function signup(req, res, next) {
  try {
    // Only pick validated email, password, name — never trust any `role` field from client
    const { email, password, name } = req.validatedBody;
    const result = await signupUser({ email, password, name });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.validatedBody;
    const result = await loginUser({ email, password });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export function getMe(req, res) {
  res.status(200).json({ user: req.user });
}
