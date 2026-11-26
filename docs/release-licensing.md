# Reader Buddy licensing review

Publisher approval is pending for the first Chrome Web Store submission.

## Shipped files

The [notice index](../extension/THIRD_PARTY_NOTICES.md) lists the third-party code and assets in the ZIP. The pinned JavaScript packages are recorded in [the build lockfile](../tools/package-lock.json). The built-in voice downloads model and voice data at runtime. The optional Python server is distributed separately from the extension ZIP.

| Component | Source evidence |
|---|---|
| kokoro-js 1.2.1 | [npm publishing revision](https://github.com/hexgrad/kokoro/commit/664c76a704021239ba59c84dcbaa4d3dece01fe9) |
| Transformers.js 3.8.1 | [npm publishing revision](https://github.com/huggingface/transformers.js/commit/2ec882e739e4cb461f8d440d4d7394cbf5372429) |
| ONNX Runtime Web and Common | The installed package records revision `89f8206ba4f1c22c39e0297fb55272e8ce8cd7d0`. The review ZIP includes the MIT license and third-party notice file from Microsoft's [ONNX Runtime 1.22.0 distribution](https://pypi.org/project/onnxruntime/1.22.0/). Verify that the notice list applies to the exact development Web build before submission. |
| Phonemizer.js 1.2.1 | [npm publishing revision](https://github.com/xenova/phonemizer.js/tree/6835144b7ee9043129222549c1ed2f6a27216278). It includes the wrapper, Rollup configuration, and a generated eSpeak NG worker and pronunciation data. |
| eSpeak NG | The [upstream source candidate](https://github.com/espeak-ng/espeak-ng/tree/0dfd1d77dd7f96ef1ea6856c9fa5cfac01599582) is available for review. The match to the embedded worker and data has not been independently reproduced. The Phonemizer.js checkout does not include the original C-to-worker build recipe. |

## Publisher decisions

- Confirm who can approve the project license and record their approved license. Add the project license at the root so the packaging script includes it in the distribution ZIP.
- Verify the exact eSpeak NG source, pronunciation data, modifications, and build instructions corresponding to the shipped worker. Review what source and build materials the publisher needs to make available for the combined distribution under the [GPLv3 terms](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/appendix_gpl.html).
- Record the approved source location and access instructions, verify access while signed out, and include the approved notices and source instructions in the final ZIP. Rebuild and verify the final package after approval.

## Privacy policy hosting

The project repository and issue tracker are private. The intended Pages URL is `https://ajeetgill.github.io/reader-buddy/privacy.html`. A repository administrator or maintainer needs to configure Pages if the repository plan permits public Pages from a private repository. Verify the policy and contact link in a signed-out browser. If the issue tracker remains private, use a public contact address or form owned by the publisher.
