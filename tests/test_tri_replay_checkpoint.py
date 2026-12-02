import sys, tempfile, unittest, json, hashlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from tri_replay_checkpoint import capture_inputs,capture_outputs,compare,require_same_inputs,sha,load_inputs
from tri_pdf_prep_fidelity import check,prepare_candidate
import fitz

class ReplayTest(unittest.TestCase):
    def make(self,root,*,different_input=False,raw_value="0.15",effective_value="0.15"):
        root.mkdir()
        files={}
        for name in ("original.pdf","scoring.pdf","exclusions.json","roster.json","card_connections.json","connections.jsonl","person_registry.jsonl"):
            p=root/name;p.write_bytes((name+(" changed" if different_input and name=="scoring.pdf" else "")).encode());files[name]=p
        prep=root/"source-prep-receipt.json";prep.write_text(json.dumps(dict(status="PASS_PREPARED_PDF_SPAN_FIDELITY",original_sha256=sha(files["original.pdf"]),prepared_sha256=sha(files["scoring.pdf"]),exclusion_manifest_sha256=sha(files["exclusions.json"]))))
        files[prep.name]=prep
        cp=root/"checkpoint"
        capture_inputs(cp,race_date="2026-12-02",track="TP",files=files,engine={"parent_sha256":"a"*64})
        out={}
        for name,value in (("raw-79.csv",raw_value),("effective-79.csv",effective_value),("model-scores.csv","0.1"),("pwin.csv","0.4")):
            p=root/name;p.write_text("race_key,program,horse_name,feature\n20261202|TP|1,1,Example Horse,"+value+"\n");out[name]=p
        r=root/"tri-receipt.json";r.write_text(json.dumps(dict(status="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME",source_to_consumed_model_score_parity="PASS",original_unmodified_79_feature_matrix_sha256=sha(out["raw-79.csv"]),scored_79_feature_matrix_sha256=sha(out["effective-79.csv"]),model_consumed_v131_scores_sha256=sha(out["model-scores.csv"]),scored_pwin_output_sha256=sha(out["pwin.csv"]))))
        out[r.name]=r;capture_outputs(cp,out);return cp
    def test_identical_replay(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);a=self.make(t/"a");b=self.make(t/"b")
            self.assertEqual(compare(a,b)["status"],"PASS_IDENTICAL_INPUT_TRI_REPLAY")
    def test_different_input_never_called_replay(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);a=self.make(t/"a");b=self.make(t/"b",different_input=True)
            with self.assertRaisesRegex(ValueError,"NOT_IDENTICAL_INPUT_REPLAY"):require_same_inputs(a,b)
    def test_first_divergent_stage(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);a=self.make(t/"a");b=self.make(t/"b",raw_value="0.16",effective_value="0.17")
            q=compare(a,b);self.assertEqual(q["stage"],"raw-79.csv");self.assertEqual(q["first_difference"]["column"],"feature")
    def test_tamper(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);a=self.make(t/"a");(a/"inputs"/"scoring.pdf").write_text("tampered")
            with self.assertRaisesRegex(ValueError,"evidence missing or altered"):load_inputs(a)
    def test_numeric_notation_not_new_score(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);a=self.make(t/"a");b=self.make(t/"b",raw_value="0.150")
            self.assertEqual(compare(a,b)["status"],"PASS_IDENTICAL_INPUT_TRI_REPLAY")

class PreparedPDFTest(unittest.TestCase):
    def fixture(self,p):
        doc=fitz.open();page=doc.new_page(width=595,height=842)
        # Match geometry, not a real horse/provider card.
        page.insert_text((19,48),"1",fontsize=11.2)
        # font bbox y offset depends on actual font metrics; use bbox measurements to
        # position name and Ratings relative to native saddlecloth top.
        for i,(program,name,y) in enumerate((("1","Alpha",100),("2","Beta",400))):
            page.insert_text((16,y),program,fontsize=11.8)
            s=[s for b in page.get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"] if s["text"]==program and abs(s["size"]-11.8)<.1][-1]
            top=s["bbox"][1]
            page.insert_text((30,top+2.2+9*1.075),name,fontsize=9)
            page.insert_text((490,top-3.7+7.3*1.075),"Ratings",fontsize=7.3)
        page.insert_text((10,350),"WORKS: surviving horse",fontsize=7.3)
        page.insert_text((10,804),"WORKS: excluded horse",fontsize=7.3)
        doc.save(p);doc.close()
    def test_late_excluded_workout_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            t=Path(tmp);source=t/"original.pdf";bad=t/"bad.pdf";good=t/"good.pdf"
            self.fixture(source)
            with fitz.open(source) as doc:
                p=doc[0];p.add_redact_annot(fitz.Rect(0,380,595,790),fill=False,cross_out=False);p.apply_redactions(images=0,graphics=0,text=0);doc.save(bad)
            keys={(1,"2","Beta")}
            with self.assertRaisesRegex(ValueError,"source span mismatch"):check(source,bad,keys)
            self.assertEqual(prepare_candidate(source,good,keys)["status"],"PASS_PREPARED_PDF_SPAN_FIDELITY")
if __name__=="__main__":unittest.main()
