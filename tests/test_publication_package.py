"""Legacy Flow/clip downloads must replace only the generated caption copy."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import publication_package as packages
from video_publication import fit_caption, project_caption_parts


class PublicationPackageTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="caption-package-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        job_id = str(uuid.uuid4())
        self.directory = self.root / job_id
        self.directory.mkdir()
        self.snapshot = {
            "id": "original-project", "studio": "clip", "title": "Sản phẩm đã duyệt",
            "fields": {"Link affiliate": "https://s.shopee.vn/original"},
            "scenes": [{"text": "GHI CHÚ NỘI BỘ: thử lại góc máy và prompt."}],
        }
        self.job = {"id": job_id, "status": "done", "engine": "trim", "snapshot": self.snapshot,
                    "output": "/media/outputs/" + job_id + "/clip.mp4"}
        self.contents = {
            "clip.mp4": b"original-rendered-video\0\xff\x01",
            "project.json": json.dumps({"project": self.snapshot}, ensure_ascii=False).encode("utf8"),
            "subtitles.srt": b"1\n00:00:00,000 --> 00:00:02,000\nApproved subtitle.\n",
            "caption.txt": b"OLD CAPTION WITH INTERNAL PRODUCTION NOTES",
        }
        for name, data in self.contents.items():
            (self.directory / name).write_bytes(data)
        self.original = self.directory / "publish-package.zip"
        with zipfile.ZipFile(self.original, "w") as bundle:
            for name, data in self.contents.items():
                bundle.writestr(name, data)
        self.original_bytes = self.original.read_bytes()

    def test_corrected_zip_has_safe_caption_and_exact_original_deliverables(self):
        for studio in ("flow", "clip"):
            with self.subTest(studio=studio):
                self.snapshot["studio"] = studio
                job_before = deepcopy(self.job)
                result = packages.package_path(self.job, self.directory)
                self.assertNotEqual(result, self.original)
                self.assertTrue(result.name.startswith("publish-package-caption-v1-"))
                with zipfile.ZipFile(result) as bundle:
                    self.assertEqual(set(bundle.namelist()), set(self.contents))
                    for name in ("clip.mp4", "project.json", "subtitles.srt"):
                        self.assertEqual(bundle.read(name), self.contents[name])
                    caption = bundle.read("caption.txt").decode("utf8")
                    self.assertEqual(caption, fit_caption(*project_caption_parts(self.snapshot)))
                    self.assertEqual(caption, "Sản phẩm đã duyệt\nhttps://s.shopee.vn/original\nCó liên kết tiếp thị.")
                    self.assertNotIn("GHI CHÚ NỘI BỘ", caption)
                self.assertEqual(self.job, job_before)
                self.assertEqual(self.original.read_bytes(), self.original_bytes)
                for name, data in self.contents.items():
                    self.assertEqual((self.directory / name).read_bytes(), data)

    def test_caption_uses_snapshot_even_if_project_file_has_later_edits(self):
        later_project = deepcopy(self.snapshot)
        later_project["title"] = "Tên sửa sau khi dựng"
        later_project["fields"]["Link affiliate"] = "https://s.shopee.vn/later-edit"
        later_bytes = json.dumps({"project": later_project}, ensure_ascii=False).encode("utf8")
        (self.directory / "project.json").write_bytes(later_bytes)
        self.job["caption_body"] = "A mutable API caption must not become the package source."
        result = packages.package_path(self.job, self.directory)
        with zipfile.ZipFile(result) as bundle:
            self.assertEqual(bundle.read("project.json"), later_bytes)
            caption = bundle.read("caption.txt").decode("utf8")
            self.assertIn("Sản phẩm đã duyệt", caption)
            self.assertIn("https://s.shopee.vn/original", caption)
            self.assertNotIn("later-edit", caption)
            self.assertNotIn("Tên sửa sau", caption)

    def test_cached_package_does_not_repeat_compression(self):
        first = packages.package_path(self.job, self.directory)
        with patch("publication_package.zipfile.ZipFile", side_effect=AssertionError("must use existing cache")):
            self.assertEqual(packages.package_path(self.job, self.directory), first)

    def test_other_studios_return_the_existing_package(self):
        self.snapshot["studio"] = "product"
        with patch("publication_package.zipfile.ZipFile", side_effect=AssertionError("must leave package alone")):
            self.assertEqual(packages.package_path(self.job, self.directory), self.original)
        self.assertEqual(self.original.read_bytes(), self.original_bytes)

    def test_missing_media_raises_controlled_error_even_with_cached_zip(self):
        packages.package_path(self.job, self.directory)
        (self.directory / "clip.mp4").unlink()
        with self.assertRaisesRegex(ValueError, "Không tìm thấy tệp thành phẩm"):
            packages.package_path(self.job, self.directory)
        self.assertEqual(self.original.read_bytes(), self.original_bytes)

    def test_unknown_files_and_path_escapes_are_never_packaged(self):
        (self.directory / "unrelated.txt").write_text("Do not include this file.")
        result = packages.package_path(self.job, self.directory)
        with zipfile.ZipFile(result) as bundle:
            self.assertNotIn("unrelated.txt", bundle.namelist())
        for output in ("/media/outputs/other/clip.mp4", self.job["output"].replace("clip.mp4", "../clip.mp4"),
                       self.job["output"] + "?download=1", self.job["output"].replace("clip.mp4", "project.json")):
            with self.subTest(output=output), self.assertRaisesRegex(ValueError, "Đường dẫn video"):
                packages.package_path({**self.job, "output": output}, self.directory)

    def test_symlink_deliverables_are_rejected(self):
        outside = self.root / "outside.mp4"
        outside.write_bytes(b"outside-the-job-directory")
        (self.directory / "clip.mp4").unlink()
        (self.directory / "clip.mp4").symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "Đường dẫn tệp"):
            packages.package_path(self.job, self.directory)

    def test_failed_build_removes_temporary_file_and_preserves_original(self):
        before = {path.name for path in self.directory.iterdir()}
        with patch("publication_package.zipfile.ZipFile.write", side_effect=OSError("disk failure")):
            with self.assertRaisesRegex(ValueError, "Không thể tạo gói đăng bài"):
                packages.package_path(self.job, self.directory)
        self.assertEqual({path.name for path in self.directory.iterdir()}, before)
        self.assertEqual(self.original.read_bytes(), self.original_bytes)


if __name__ == "__main__":
    unittest.main()
