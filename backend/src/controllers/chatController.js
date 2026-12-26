import { getRecentChatMessages, postChatMessage } from '../services/chatService.js';

export async function listChatMessages(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const limit = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : 50;
    const messages = await getRecentChatMessages(id, limit);
    res.status(200).json({ messages });
  } catch (err) {
    next(err);
  }
}

export async function createChatMessage(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const { text } = req.validatedBody;
    const message = await postChatMessage({
      matchId: id,
      user: req.user,
      text,
    });
    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
}
