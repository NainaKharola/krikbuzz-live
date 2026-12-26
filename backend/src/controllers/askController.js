import { answerMatchQuestion } from '../ai/askTheMatch.js';

export async function askMatch(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const { question } = req.validatedBody;
    const result = await answerMatchQuestion(id, question);
    res.status(200).json({
      answer: result.answer,
      source: result.source,
      grounded: result.grounded,
    });
  } catch (err) {
    next(err);
  }
}
