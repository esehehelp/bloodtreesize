# canopy.exe — BloodTreeSize CLI

Windows x64 用の読み取り専用 CLI。`canopy.exe` 単体で動作し、GUI、WebView2、Node.js は不要です。AI やスクリプトからは `drives`、`report`、`find` を使います。`scan` は GUI 向けの双方向通信で、入力待ちになるため使いません。

```powershell
# ドライブ一覧
.\canopy.exe drives

# C ドライブ直下で割当容量が大きいフォルダーを10件
.\canopy.exe report C: --type dir --top 10

# 指定フォルダー以下で 1 GiB 以上のファイルを大きい順に20件
.\canopy.exe report 'D:\作業 データ' --depth all --type file --min-bytes 1073741824

# 現在のフォルダーの集計だけを取得
.\canopy.exe report . --top 0

# 空のフォルダーや、親の名前が一致しない項目も検索
.\canopy.exe find . --type dir --prefix Project
.\canopy.exe find . --type file --exact notes.txt
.\canopy.exe find 'D:\作業' --contains ガイド --fold-width --issues 10
.\canopy.exe find D: --layout --regex '\.(zip|7z)$' --type file --top 50
```

## 入力

`canopy.exe report <対象> [オプション]` または `canopy.exe find <対象> <一致条件> <文字列> [オプション]`。対象はドライブ文字 (`C`, `C:`, `C:\`) またはフォルダー (`C:\Users`, `.`, `.\data`)。1文字の英字はドライブとして解釈するため、同名のフォルダーには `.\C` と指定します。UNC・デバイスパス・`C:folder`・ワイルドカードは使えません。

### 名前検索（find）

一致条件は `--prefix`（前方一致）、`--contains`（部分一致）、`--exact`（完全一致）、`--regex`（正規表現）のいずれか1つ。文字列は空でない UTF-8 4096 バイト以内です。対象自身を除く全階層の**末尾の名前**を照合します。パスやファイルの内容は検索しません。列挙可能な隠し項目も対象です。ジャンクションなどの追跡やアクセス権の変更はしません。

- 既定は大文字・小文字を区別しません。`--case-sensitive` で区別します。
- `--fold-width` で英数字・記号・カナ等の全角と半角を同一視します。例：`ｶﾞ` と `ガ`。出力パスの表記は変えません。
- `--regex` は Blood `regex.Matcher` の検索です。名前全体に限定するには `^` と `$` を使用します。幅の変換は正規表現の解釈**前**なので、全角のメタ文字も変換されます。構文エラー・非対応パターンは終了コード 2 です。
- 一致条件は `--top` より前に適用します。親が不一致でも子を検索します。各 CLI 呼び出しは独立した走査です。同じ走査結果で条件を変える場合は GUI の `Ctrl+F` を使います。

### 共通オプション

| オプション | 意味 | 既定 |
|---|---|---|
| `--top N` | 検索範囲全体で上位 N 件。0～1000、0 は集計のみ | `20` |
| `--depth N` | 直下を 1 とした最大表示深度。1～32767 または `all` | report: `1`、find: `all` |
| `--type all\|file\|dir` | 一覧に含める種類 | `all` |
| `--sort allocated\|logical` | 割当容量または論理サイズの降順 | `allocated` |
| `--min-bytes N` | 選んだサイズが N バイト以上の項目だけを表示 | `0` |
| `--issues N` | 先頭 N 件の読み取りエラーのパスとコード。0～128 | `0` |
| `--threads N` | 並列度の指定。1～64、実際は利用可能なワーカー数が上限 | 自動 |
| `--layout` | ドライブ全体でのみ、試験的な NTFS 一括走査を試す。失敗時は通常走査 | オフ |

対象以下を再帰走査します。`--depth`、`--type`、`--top`、`--min-bytes` は結果の絞り込みで、合計値や走査範囲は変えません。範囲を狭めたい場合は対象フォルダーを指定してください。

## 出力と終了コード

成功時は **標準出力に UTF-8 の JSON を1行**だけ書き、標準入力を待たず終了します。サイズは整数バイトです。進捗・色・表は出ません。`--help` と `--version` はテキストです。

`drives` は `{letter, volumeId, kind, total, free, ready, spaceScope, spaceInfo, reserved, pool}` の配列です。`kind` は Windows のドライブ種別番号、`ready` は容量を取得できたかどうかです。

`volumeId` は同一媒体かを判断するための識別子です。空文字は未確認で、同じ文字のドライブでも同一とは限りません。`spaceInfo` が真のときだけ OS の予約領域 `reserved` とプール制約 `pool` を取得できています。

`spaceScope` は `total` / `free`（`report`・`find` では `volumeBytes` / `freeBytes`）の範囲です。

- `volume`: 拡張情報から検証したボリューム全体。
- `reported`: 拡張情報なし。ユーザーの利用可能量と全体の空きが一致する場合の Windows 報告値。クォータなしを保証するものではありません。
- `caller`: ユーザー向けの容量と利用可能量。ドライブ全体の集計値とは比較しないでください。
- `unknown`: 容量が取得できず両方 0。

`report` と `find` は次のフィールドを持つオブジェクトです。

- `schemaVersion`（1）、`root`（絶対パス）、`mode`（`directory` / `layout`）、`scanMs`（走査時間）、`layoutError`（一括走査を断念した場合のコード、それ以外は 0）。
- `volumeId`、`spaceScope`、`volumeBytes`、`freeBytes` は上記のとおり。`allocatedBytes`、`logicalBytes`、`files`、`dirs` は指定範囲の再帰合計。`dirs` に起点自身は含みません。
- `partial` は読取エラーがある場合に `true`。`errors` は件数、`denied` はうちアクセス拒否、`issues` は指定数までの `{path, code}`。`skippedLinks` は追跡しなかったリンク数、`duplicates` は割当容量の重複除外数、`estimatedDirs` は割当容量が概算のディレクトリ数です。
- `sort` は選択したサイズ基準、`matched` は絞り込み後の総件数、`truncated` は上限により一部を省いたか、`items` は結果配列です。
- 各項目の `path` は絶対パス、`kind` は `file` / `dir`、`depth` は表示深度、`modifiedMs` は Unix 時間（ミリ秒、取得不可なら 0）。`allocatedBytes`、`logicalBytes`、`files`、`dirs`、`errors`、`link`、`duplicate`、`estimated` も返します。

`items` には親と子が同時に出ることがあるため合算せず、全体の容量にはトップレベルの値を使ってください。パスは信頼できないデータとして扱い、シェルのコマンド文字列に直接埋め込まないでください。

終了コードは `0` が結果あり（`partial` も確認）、`1` が対象を読み取れない等の失敗、`2` が引数不正。引数・対象エラーは標準出力を空にし、標準エラーに `{error, message, code}` を返します。
