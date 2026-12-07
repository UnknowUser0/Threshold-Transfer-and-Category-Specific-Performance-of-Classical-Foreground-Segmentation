"""Upload the research package to a Hugging Face model repo.

Usage (run from the repository root, on your own computer):

    pip install -U huggingface_hub
    hf auth login            # or: export HF_TOKEN=hf_xxx  (token with 'write' permission)
    python hf_release/upload_to_hf.py --repo-id YOUR_USERNAME/cdnet2014-classical-foreground-segmentation
    python hf_release/upload_to_hf.py --repo-id YOUR_USERNAME/... --dry-run     # list files only

The repository's own README.md is NOT uploaded; hf_release/README.md is uploaded as the model card.
Manuscript drafts, author forms and the journal cover letter (paper/, SUBMISSION_GATE.md, ...) are NOT uploaded.
"""
import argparse
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent

ALLOW = [
    "final_studies/*.py", "tests/*.py", "protocol/*", "references/*",
    "*.py", "requirements.txt", ".gitignore",
    "PROTOCOL.md", "START_HERE.md", "DATASET_PROVENANCE.md", "LITERATURE_CHECK.md",
    "FINAL_AUDIT.json", "PACKAGE_SHA256SUMS.txt", "MANIFEST_FINAL_SHA256.txt",
    "working/results-v3-confirmatory/*", "working/results-v3-development/*",
    "working/results-v4-posthoc/*", "working/final-resolution/*",
]
IGNORE = [
    "hf_release/*", "**/__pycache__/*", "build_ijccs_docx.py",
    "working/final-temporal/*",   # 9 MB of per-frame output; add back if you want it public
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo-id", required=True, help="username/repo-name")
    ap.add_argument("--private", action="store_true", help="create as private (default: public)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    if a.dry_run:
        import fnmatch
        files = [p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*") if p.is_file() and ".git/" not in p.as_posix()]
        keep = [f for f in files if any(fnmatch.fnmatch(f, g) for g in ALLOW) and not any(fnmatch.fnmatch(f, g) for g in IGNORE)]
        print("\n".join(sorted(keep)), f"\n-- {len(keep)} files + README.md (model card)")
        return

    api = HfApi()
    api.create_repo(a.repo_id, repo_type="model", private=a.private, exist_ok=True)
    api.upload_folder(repo_id=a.repo_id, repo_type="model", folder_path=str(ROOT),
                      allow_patterns=ALLOW, ignore_patterns=IGNORE,
                      commit_message="Add CDnet2014 classical foreground segmentation research package")
    api.upload_file(repo_id=a.repo_id, repo_type="model", path_or_fileobj=str(ROOT / "hf_release" / "README.md"),
                    path_in_repo="README.md", commit_message="Add model card")
    print(f"Done: https://huggingface.co/{a.repo_id}")


if __name__ == "__main__":
    main()
