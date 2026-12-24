# 15 Final Review (the last step before a report is sent)

Run this when every section is written, the photographs and drawings are in and the Word file is final, or when the engineer asks for a "final review" or "check the report". It reads the finished report from cover to last page the way a senior reviewer, an insurer or an opposing engineer would. It is not a proofread: report what would stand out to that reader, not every small thing.

07 checks one section while it is drafted. This step checks the whole document that leaves the office.

## Inputs
- **Strata (Job ID):** call `strata_review_report(job_id)`. It returns the finished report's text with its real numbers, a list of automatic checks, and how many pages there are. Then call it with `pages` ("1-8", then "9-16" and so on) and look at every page. Use one page number to look closer. Also read the job's documents that hold the facts: the instructions (PO or email) and the inspection report.
- **Without Strata:** the finished Word file or PDF attached in the chat. If only text is given, say that the layout was not checked.
- Look at the finished file only, never at an earlier draft in the chat. If Strata says that changes are not in the Word file yet, ask the engineer to open the job once, then start.

## What to report, and what not
Ask of every point: would a careful reader notice this and be misled, or think less of the report? If not, leave it out.
- Report: contradictions, gaps in the reasoning, wrong or impossible facts, things left over, pictures that do not match their words, pages that look broken.
- Do not report: matters of style or taste, wording that could merely be nicer, the template's fixed lines, the house style in 00, accepted usage in library paragraphs, or anything the engineer has already decided in this job.
- Every finding has a place (paragraph, photograph, figure or page number) and rests on something you can quote or point at. No guesses about the site.
- At most about 12 findings. When one mistake repeats, it is one finding with all its places.
- Finding nothing is a good result. Say so, and do not search for something to fill the list.

## A. Logic
Follow each issue through the whole report: instructions, observation, discussion, conclusion, recommendation.
1. **The same story everywhere:** cause, primary and secondary, event or long-term, and the certainty word are the same in Discussion, Conclusions, Resultant Damage and Recommendations.
2. **Nothing hangs in the air:** a conclusion has a discussion and an observation or document behind it; a recommendation has a problem it solves; damage or a defect that was observed is discussed; something found non-compliant or unsafe has a recommendation, and something found adequate is not replaced without a reason.
3. **The questions are answered:** each question in the client's instructions has an answer somewhere, or the report says why not.
4. **Facts agree:** storeys, materials, orientation, rooms, sides (left, right, north, east), measurements, dates, ages and names are the same each time they appear, on the cover, in the text, in captions and on drawings.
5. **Comparisons hold:** a measured value against a limit leads to the right verdict (3 degrees against a minimum of 5 is not compliant), and units match. The clause or table named is the one that is quoted.
6. **Time works:** loss, inspection and report date in the right order; repairs done before or after the inspection as the text says; age and year of construction fit.
7. **Event jobs:** each damage belongs to the event or to another cause; the Resultant Damage list matches that; repairs offered without prejudice are not described as event damage.
8. **Limits are stated:** what could not be seen, tested or confirmed is said so, and is not stated as fact later.

## B. Pictures and references
1. Each photograph shows what its caption says, is the right way up and is not one of another property. The numbers in the observations lead to the right photographs.
2. Figures are the ones the text describes and are readable. The aerial marks stand on the subject property, and the north mark is there.
3. Drawings: the right property, the right way round, and the title of the appendix fits them.
4. References to figures, photographs, appendices and sections lead somewhere.

## C. How it looks
From the pages, at arm's length:
1. Two photographs on a page, each with its caption. No page that is empty or has one stray line by accident. A section or appendix that starts on a new page is meant.
2. No heading alone at the bottom of a page, no picture away from its caption, nothing cut off or running over the margin.
3. Numbering runs on, lists look alike, quotes are in italics, no sudden change of font, size, bold or colour.
4. Cover, header, footer and contents list are filled in and agree with the report.
5. Nothing left from drafting: placeholders, notes in square brackets or capitals, yellow or red text, "OR" between two versions.

The automatic checks cover a part of this. Confirm each one before passing it on, and drop those that are meant (the same photograph used twice on purpose, for example). The pages are drawn by the online editor, so a line can break elsewhere in Microsoft Word: judge the layout, not single line ends.

## Output (in the chat, never in the report)
Start with the version tag line, then one line with the verdict: "Ready to send", "Ready after small corrections" or "Not ready yet", and the main reason.

Then two short lists, the most important first. Leave out an empty one.
- **Fix before sending:** wrong, contradictory, missing or left over.
- **Worth a look:** may be meant; the engineer decides.

One finding per line: place, what is wrong in one sentence, and the suggested words or action. Quote both places when two parts contradict each other. Then one line naming what was not checked (for example, pages that could not be shown).

## In Strata
- Put the same findings into the job with `strata_update_job(job_id, {"check": {"verdict": "...", "items": [{"level": "fix" or "look", "where": "5.12", "what": "...", "fix": "..."}]}})`. The engineer sees them under Export → Final review.
- Change nothing in the report by yourself at this step. When the engineer says which findings to apply ("apply 1 and 3"), change only those, in the engineer's own wording style, and send them as a normal patch.
- After corrections, run the review once more and report only what is new or still open.
