# Third-party notices for the Chat presentation

Presentation behavior was reviewed against stablyai/orca v1.4.290 (MIT). The paired protocol notices are in vendor.

## Marked (MIT)

# License information

## Contribution License Agreement

If you contribute code to this project, you are implicitly allowing your code
to be distributed under the MIT license. You are also implicitly verifying that
all code is your original work. `</legalese>`

## Marked

Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/)
Copyright (c) 2011-2018, Christopher Jeffrey (https://github.com/chjj/)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Markdown

Copyright © 2004, John Gruber
http://daringfireball.net/
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
* Neither the name “Markdown” nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

This software is provided by the copyright holders and contributors “as is” and any express or implied warranties, including, but not limited to, the implied warranties of merchantability and fitness for a particular purpose are disclaimed. In no event shall the copyright owner or contributors be liable for any direct, indirect, incidental, special, exemplary, or consequential damages (including, but not limited to, procurement of substitute goods or services; loss of use, data, or profits; or business interruption) however caused and on any theory of liability, whether in contract, strict liability, or tort (including negligence or otherwise) arising in any way out of the use of this software, even if advised of the possibility of such damage.


## highlight.js (BSD-3-Clause)

BSD 3-Clause License

Copyright (c) 2006, Ivan Sagalaev.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Native Chat composer suggestions

Orca v1.4.284, commit `d02f63665294434d86853308bdff93e484b43ca2`,
is the source for the composer matchers, item derivation and token replacement
under `vendor/native-picker/shared/native-chat/input`. Its Quick Open ranking
and folder expansion are in `vendor/native-picker/shared/quick-open`. The React listbox and row
button in `vendor/native-picker/PickerParts.tsx` are extracted from the native
renderer. The VS Code adapter supplies the webview styling, focus events and
host requests. The upstream MIT license accompanies the extract in
`vendor/native-picker/LICENSE`. The notices for React, React DOM, Scheduler
and Floating UI accompany their bundles in `vendor/native-picker-dependency-notices.txt`.

## Portable Native Chat components

The files under `vendor/native-chat` and `media/native-chat-appearance.css` are
from Orca v1.4.284, commit `d02f63665294434d86853308bdff93e484b43ca2`.
They include Orca's native composer editor, pills, primary action, transcript
viewport and own-message bubble. The VS Code provider and transport adapter
are in `media/native`. The upstream MIT license is in
`vendor/native-chat/LICENSE`. Bundled package notices are in
`vendor/native-chat-dependency-notices.txt`.

## Native transcript additions

The native Markdown, paced reveal, reasoning row, user-message body, code block,
tool row, diff card and structured approval and question cards are from the same
Orca v1.4.284 pin. The theme declarations used by the stylesheet generator are
extracted from the pinned renderer’s `assets/main.css`. Tailwind CSS generates
the classes directly from the portable compile graph. Desktop clipboard IPC and
native upload, visual and link services have explicit webview adapter boundaries.


## Native turns and keyboard

The turn membership, journal projection, elapsed-status components, turn diff
rollup, subagent disclosure and composer keyboard logic are from the same
Orca v1.4.284 MIT pin. VS Code supplies prompt history, scoped operations,
file reveal eligibility, and in-memory structured draft retention. The turn
rollup has an optional Desktop Hide control, disabled in the sidebar.

## Native row actions

The rewind button and row-eligibility predicate come from Orca v1.4.284
(`d02f63665294434d86853308bdff93e484b43ca2`). The button uses a VS Code
confirmation callback in place of the Desktop dialog provider. The message
copy button uses the existing VS Code clipboard adapter.

## Fork, subagent sheet, and attachments

Orca v1.4.284 supplies the Fork action, fork eligibility and context-boundary
logic, assistant action toolbar, timestamp, subagent sheet, header, keyboard
and transcript projection, and attachment store path predicate. The image tile
adapts Orca's transcript thumbnail markup to a VS Code host-validated raster
provider. The preview uses the existing Radix UI dependency. Desktop's image
pan and zoom, gallery, clipboard, and external resource providers are not bundled.

## Child controls and image navigation

Orca v1.4.284 supplies the task eligibility projection, fork-source divider,
and the original PanZoomImageSurface, its viewport and zoom geometry.
The VS Code adapters supply stock session mutations, a named file-open route,
bounded raster reads, and the existing Radix modal shell.

## Side pane, composer shell, and transcript gallery

Orca v1.4.284 supplies the shared composer and transcript controls, composer
card treatment, native image-gallery capture and ordering helpers, and
the pan/zoom canvas. The VS Code pane adapter maintains independent
host-scoped journal subscriptions and only permits bounded raster previews.

The 0.14.0 side pane uses the same pinned native prompt editor, side-chat pill,
picker listbox, transcript and subagent controls through a separate pane-scoped
adapter. No upstream dependency or companion changes were needed.

The 0.16.0 composer uses the original Orca attachment size, chunk, filename,
inline image and file-reference policies from the pinned v1.4.284 source.
`src/shared/native-chat/input/composer/agent-inline-image-types.ts` is
vendored unchanged under the same MIT license.

The portable 0.17.0 draft thumbnail follows the chip, pending state,
preview and removal presentation of the MIT-licensed v1.4.284
`attachments/chips/NativeChatImageAttachmentPreview.tsx`. It uses the
existing vendored upstream raster dimension parsers and preview limits.
Its local browser object ownership replaces the Desktop host-path and
IPC preview providers.

The 0.21.0 file-picker control uses the unchanged MIT-licensed v1.4.284
`composer/controls/NativeChatAttachButton.tsx` with the VS Code file-input adapter.
