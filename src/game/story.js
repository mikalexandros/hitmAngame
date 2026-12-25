// THE WORDS. Only the director writes here. An empty text means the client acts without speaking.
//
// How to fill it in:
//   - client1 is the first client in clients.js, client2 the second, and so on. (The client's own name from clients.js works as a key too.)
//   - Every client has a few ways to play the scene; each [ ... ] below is one of them, in the order of `acts` in clients.js.
//   - at   = seconds after the client has reached the table. From there a scene lasts 7 to 13 seconds; a line that starts after 6 is not always reached.
//   - text = what is said, typed between the quotes. It stays up long enough to read, or until the next line starts.
//   - Lines can be added or removed; copy a { at: ..., text: '' } and change the number.
export const STORY = {
  client1: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
  client2: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
  client3: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
  client4: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
  client5: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
  client6: [
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
    [{ at: .5, text: '' }, { at: 3, text: '' }, { at: 6, text: '' }],
  ],
};
