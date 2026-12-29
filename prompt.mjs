// M1's chat format, oldest first. Earlier questions that got no reply are left out, and the oldest
// turns are dropped until `fits` accepts the prompt. The newest question may be as long as `fitsAlone` allows.
export function chatPrompt(messages, fits, fitsAlone = fits) {
  const turns = [];
  messages.slice(0, -1).forEach((message, i) => {
    if (message.role === 'user' && messages[i + 1].role === 'assistant') {
      turns.push(`User: ${message.content}\nSpectrum: ${messages[i + 1].content}<|endoftext|>\n`);
    }
  });
  let question = messages.at(-1).content;
  const build = () => `${turns.join('')}User: ${question}\nSpectrum:`;
  while (turns.length && !fits(build())) turns.shift();
  while (question && !fitsAlone(build())) question = question.slice(Math.ceil(question.length / 8)); // one very long paste: keep its end
  return build();
}
