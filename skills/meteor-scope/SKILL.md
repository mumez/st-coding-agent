---
description: Measures Pharo/Smalltalk code quality with MeteorScope's Meteor Score (a per-class penalty score; 0 = nothing stands out, higher = better place to start refactoring) by evaluating MtMeteorScope in the connected Pharo image through the smalltalk-interop MCP `eval` tool, then explains the ranked classes and gives concrete refactoring hints from the worst methods' source. Use it whenever the user asks for the Meteor Score / MeteorScope report of a package or a group of packages, asks where to refactor or what smells in the Pharo packages they are developing, or wants to judge the quality, maintainability or complexity of an existing Smalltalk library with metrics, even if they don't say "MeteorScope", e.g. "aggregate the MeteorScore of package X", "is there anything worth refactoring?", "measure the quality of the XXX library with MeteorScope", "which classes in Seaside are the most complex?".
metadata:
    github-path: skills/meteor-scope
    github-pinned: v1.0.0
    github-ref: refs/tags/v1.0.0
    github-repo: https://github.com/mumez/MeteorScope
    github-tree-sha: 22191d20a738f6345d216e2c4de9fabdb93dde9c
name: meteor-scope
---
# MeteorScope

MeteorScope scores every class of a set of packages with the **Meteor Score**: ten graded items (class size, instance variables, class-side state, depth in the project's hierarchy, and per-method lines of code, arguments, temporaries, nesting, `ifTrue:ifFalse:` count, inherited variables), summed into one penalty per class. The point is to find *where to start refactoring*: a class-level total, because how to split a long method or a crowded class has to be decided together with the class around it.

All work happens inside the running Pharo image via the smalltalk-interop MCP tools (`eval`, `get_method_source`). Read-only: this skill reports and advises; it never changes code unless the user asks for that afterwards.

## 1. Check that MeteorScope is loaded

```smalltalk
Smalltalk globals includesKey: #MtMeteorScope
```

If `false`, MeteorScope has to be loaded. Loading fetches from GitHub and changes the image, so before loading ask the user to confirm, saying what will be loaded (the repository `github://mumez/MeteorScope:main/src`, its default group: Core, Scorer, Reporter, all this skill needs) and how (the tool call below, or the load expression itself on the `eval` path). If the request already allows loading ("install it if it's missing"), that counts as the confirmation: say in one line what you are loading and go ahead in the same turn.

- **If the smalltalk-interop `install_project` tool is available** (the simpler way), call it with `project_name: "MeteorScope"` and `repository_url: "github://mumez/MeteorScope:main/src"`, leaving out `load_groups` (so it loads the default group) and `force`.
- **Otherwise**, run this load expression with `eval`:

```smalltalk
Metacello new
	baseline: 'MeteorScope';
	repository: 'github://mumez/MeteorScope:main/src';
	load.
```

(A bare `load` loads the default group too.) After any load attempt, whether it succeeded, failed or timed out (a slow fetch can time out while the load goes on in the image), re-run the check above in a new `eval`: the check decides, not the load's reply. If it answers `true`, go on to step 2. If it still answers `false`, show the user the load's error and stop. `force` (it overwrites conflicting or locally modified packages in the image) or the other load path are for the user to choose, so offer them as options and do not try them on your own.

If `eval` itself fails (no connection), say so and stop; the `st-init` / `pharo-dev-spaces` skills cover connecting to an image.

## 2. Decide the target packages

`MtMeteorScope packageNameMatches: 'Pattern'` collects every loaded package whose name matches, case-insensitively, with `*` and `#` wildcards. Pick the pattern from the request:

- **A named package or library** ("package X", "the Teapot library"): first list what actually matches, so you neither miss sub-packages nor pull in unrelated ones:
  ```smalltalk
  ((PackageOrganizer default packages select: [ :p | 'Teapot*' match: p name ]) collect: #name) asSortedCollection asArray
  ```
  Prefer a prefix pattern like `'Teapot*'` or `'Seaside-*'` for a library, an exact name for a single package. If nothing matches, the library is not loaded: tell the user (offer to look for its baseline) rather than guessing another name.
- **"The packages I'm developing" / "this project"**: derive them from the current repository. Read `.project` (`srcDirectory`, usually `src`) and take the package directory names under it (directories with a `package.st`), leaving out `BaselineOf*`. Use a common prefix if they share one (`'MeteorScope-*'`), otherwise `MtMeteorScope packages: (#('PkgA' 'PkgB') collect: [ :n | n asPackage ])`. The image measures the code *loaded in the image*; if the user has unimported edits in `src/`, mention that the report reflects the image, and offer to re-import first.

Test-related classes (TestCase subclasses and packages named like `*-Tests`) are excluded by default, so including test packages in the pattern is harmless; they show up only as `excludedByReason.testRelated`.

## 3. Get the report

Use this expression. `reportSimpleJson` leaves out the `rules` (the defaults unless the user changed them; if they did, read them with the rules expression in step 5) and the `excluded` list (can be hundreds of entries for a big library; the summary already counts them by reason), and answers compact JSON to keep the output small:

```smalltalk
((MtMeteorScope packageNameMatches: 'Teapot*') reporter worst: 20) reportSimpleJson
```

What comes back:

- `summary`: over every scored class, whatever the filters: `classCount`, `zeroScoreRatio`, `p50`/`p90`/`p95`/`p99`, `max`, `minScoreCount` (classes ≥ the reporter's `minScore`, 10 by default), `excludedCount`, `excludedByReason`.
- `classes`: the listed classes, worst first, each with `rank`, `class`, `package`, `isExtension`, `score` and a `breakdown` of the items that cost points: `value`, `riskGrade` (low 1 pt / middle 3 / high 9, +3 per doubling beyond high), `points`, and for method items `worstSelector`, `worstSide` (`instance` / `class`) and `otherMiddleOrHighRiskMethodsCount` (how many more methods share the problem; each adds 0.5, capped at 9).

The default filter lists only classes scoring **10 or more**. If `classes` is empty, that is a good result, not an error; to still show the relatively weakest spots, rerun it as `(((MtMeteorScope packageNameMatches: 'Teapot*') reporter minScore: 1) worst: 10) reportSimpleJson` and present them as "minor". That relaxed summary's `minScoreCount` counts classes ≥ 1, so take the number of classes ≥ 10 from the default-filter summary.

The filters (`minScore:`, `worst:`, `topPercent:`) answer a *new* reporter and leave the receiver unchanged, so wrap each filtered reporter in parentheses before sending the next message, as above. A cascade such as `... reporter worst: 20; reportSimpleJson` silently keeps the defaults: the `;` sends `reportSimpleJson` to the unfiltered reporter. The same goes for any re-run expression you show the user.

Other forms when the user asks for them, in place of `reportSimpleJson` or `worst: 20` in the same expression: `reportJson` (the full pretty JSON), `reportCsvTo: '/path/file.csv'` / `reportJsonTo:` (write a file; String path), `topPercent: 5`, `minScore: n`. Scoring settings go through the scope's scorer, so they need the scope in a variable within the same `eval`:

```smalltalk
| scope |
scope := MtMeteorScope packageNameMatches: 'Teapot*'.
scope scorer shouldExcludeTestRelatedClasses: false.   "score tests too; or shouldExcludeExtensions: true"
(scope reporter worst: 20) reportSimpleJson
```

For one class: `(MtMeteorScorer classScorerOf: SomeClass) breakdown`.

A class that a package only *extends* appears with `isExtension: true`, scored only on the methods that package adds; say so when you list it, since its class-level size is someone else's.

## 4. Read the numbers in context

Reference distribution, from the calibration corpus (Pharo plus Soil, Seaside, Toplo, Bloc; about 11,000 classes): two thirds of classes score 0; P75 = 1, P90 = 4, **P95 = 9**, P99 = 22.5, max 62 (`String`). About 2–5% of a typical code base scores ≥ 10. So:

- 0: nothing stands out. 1–9: a minor item or two. ≥ 10: worth a look (roughly the worst 5%). ≥ 20: among the worst ~1%.
- For a library-quality question, compare the summary with that baseline: a `zeroScoreRatio` above ~0.65 and a share of ≥ 10 classes (`minScoreCount / classCount` of the default-filter summary) under ~5% is typical-or-better; well above that means complexity is concentrated or widespread. Point out whether the penalties come from a few classes or are spread out.
- The score flags *where to look*, not bugs. A parser or a protocol state machine is legitimately branchy; say so when the code shows it.

## 5. Look at the worst methods and give concrete hints

For the top 3–5 listed classes (fewer if the user asked for just the score), read the `worstSelector` of their highest-point method items with `get_method_source` (`is_class_method: true` when `worstSide` is `class`). For class items (`totalMethods`, `numberOfVariables`, `classSideState`, `depthInProject`) skim the class's shape instead; in Pharo 12+ `organization` and `instanceVariableNames` are gone, so use:

```smalltalk
{ STONReader instVarNames. STONReader class instVarNames. STONReader classVarNames.
  STONReader protocolNames collect: [ :p | p -> (STONReader selectorsInProtocol: p) size ] } printString
```

(End an `eval` with `printString` whenever the result is not a String, Number, Boolean or a collection of those, e.g. Associations; otherwise the tool cannot return it.)

Then give a hint grounded in what the code actually does, naming the method and the move, and say which item's points the move would remove (e.g. "flattening it to depth 2 drops `nestingDepth` from middle to nothing, −3.5"): that is what makes a hint actionable. Typical moves per item:

Thresholds (low / middle / high; a value at or above one earns that grade) and the usual moves:

| Item | Thresholds | Usual move |
|---|---|---|
| `totalMethods` (instance + class methods) | 25 / 40 / 90 | Extract Class along groups of methods that use disjoint variables (look at the protocols) |
| `numberOfVariables` | 5 / 8 / 12 | Extract Class for a cluster of variables that travel together |
| `classSideState` (class vars + class instance vars) | 3 / 6 / 10 | Move configuration to instances or a SharedPool; question global caches |
| `depthInProject` | 4 / 5 / 7 | Check whether intermediate levels add behavior; prefer composition / delegation where they don't |
| `linesOfCode` | 20 / 25 / 50 | Extract Method around the commented or blank-line-separated steps |
| `numberOfArguments` | 4 / 5 / 7 | Introduce a parameter object, or a builder / configuration object |
| `numberOfTemporaryVariables` | 5 / 7 / 10 | Extract Method; temps that travel together often want a Method Object |
| `nestingDepth` | 3 / 4 / 6 | Guard clauses / early return, extract the inner block body into a method |
| `numberOfIfTrueIfFalse` | 3 / 4 / 6 | Polymorphism (class per case), a dispatch dictionary, or double dispatch for type tests |
| `numInheritedVariables` | 3 / 5 / 8 | Access inherited state through superclass methods instead of the variables directly |

These are the defaults (`MtMeteorScorer defaultRules`), which a fresh `eval` always uses. If the expression changed the rules (e.g. `scope scorer rules` with `weight:`), read them in that same expression with `(scope scorer rules collect: [ :r | r name -> r thresholds ]) printString`, or use `reportJson`, whose `rules` lists them.

When `otherMiddleOrHighRiskMethodsCount` is large, say the problem is spread through the class (a design-level issue), not local to the worst method.

## 6. Answer format

Answer in the user's language. Keep it scannable:

1. **Target and summary**: which packages were measured, `classCount`, share of zero-score classes, P95 / max, number of classes ≥ 10 (from the default-filter summary), excluded counts by reason, and a one-line verdict against the reference distribution.
2. **Ranked table**: rank, class (mark extensions), package, score, and the main items as `item value (points)`, e.g. `nestingDepth 5 (3.5) in #writeObject:`.
3. **Refactoring hints** for the top classes, based on the source you read: per class, 2–3 bullets naming the method, the move, and the points it would remove. Weigh each hint by its evidence: a middle or high risk grade, a large overflow, many `otherMiddleOrHighRiskMethodsCount`, or a class at or above 10 is a strong finding; a single low-grade item just over a threshold is a weak one. For strong findings, quote the offending part of the method in a ```smalltalk code block (the nested branch, the long stretch, the argument list; a few lines, not the whole method), so the problem stands out without opening the browser, and present the move as a recommendation, not as optional: well-founded hints lose their point when hedged. For weak findings, a sentence in prose is enough, without a code block, and calling the move optional is fine; quoting every minor spot blurs the focus on the ones that matter. When a flagged spot is fine as it is (a facade's size, a constructor's arguments, a parser's branches), say so and why.
4. **Suggested order**: when two or more moves are worth making, end with a short numbered order of work (strongest findings and biggest point drops first, cheap safe changes before design-level splits) and the expression to re-run the report afterwards. Spots you judged fine stay in the hints, not in the order. When nothing is worth changing, say so instead of an order.
5. If the user may want to keep the result, offer to write the full report with `reportJsonTo:` / `reportCsvTo:`.

Do not dump the raw JSON unless asked; the user wants the conclusions.
