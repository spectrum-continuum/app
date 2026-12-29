// M1's chat format, oldest first. Earlier questions that got no reply are left out. Until `fits` accepts
// the prompt: the oldest turns go, then the end of the last reply, then the start of a very long question.
export function chatPrompt(messages, fits) {
  const turns = [];
  messages.slice(0, -1).forEach((message, i) => {
    if (message.role === 'user' && messages[i + 1].role === 'assistant') turns.push([message.content, messages[i + 1].content]);
  });
  let question = messages.at(-1).content;
  const build = () => turns.map(([asked, reply]) => `User: ${asked}\nSpectrum: ${reply}<|endoftext|>\n`).join('')
    + `User: ${question}\nSpectrum:`;
  while (turns.length > 1 && !fits(build())) turns.shift();
  // A follow-up is usually about the last reply, so keep its beginning rather than forget it.
  while (turns.length && turns[0][1] && !fits(build())) turns[0][1] = turns[0][1].slice(0, Math.floor(turns[0][1].length * 7 / 8));
  if (turns.length && !fits(build())) turns.shift();
  while (question && !fits(build())) question = question.slice(Math.ceil(question.length / 8)); // one very long paste: keep its end
  return build();
}
