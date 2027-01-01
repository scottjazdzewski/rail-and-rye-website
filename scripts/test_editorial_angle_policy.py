import unittest
from editorial_angle_policy import audit, require_diversity, source_angles, has_speed_figure

def fixture(i,product="Radar",history=True,copy=None):
    name=f"Runner {i}"
    h={"entry":{"horse_name":name},"history":[{"condition_line":"Mar 10 $20K Claiming Fast bumped start, rallied wide","surface":"dirt","distance_f":6,"days":35,"header":"Runner finished second"}] if history else [],"source_lines":[]}
    e={"product":product,"track":"Sample Park","race":i,"program":str(i),"horse":name,"candidate":h}
    if product=="Target":e["favorite"]={"entry":{"horse_name":"Other Horse"},"history":[]}
    return {"decision":"PASS","analysis":copy or f"{name} posted a 91 last time."},e

class Angles(unittest.TestCase):
    def test_overuse_is_copy_only_and_product_specific(self):
        rows=[fixture(i) for i in range(1,9)]+[fixture(i,"Target") for i in range(1,5)]
        issues=audit("2027-01-02",rows)
        self.assertEqual(sum(x["product"]=="Radar" for x in issues),6)
        self.assertEqual(sum(x["product"]=="Target" for x in issues),3)
        self.assertEqual(set(d["decision"] for d,e in rows),{"PASS"})
        with self.assertRaisesRegex(ValueError,"EDITORIAL_COPY_ONLY_REVIEW_REQUIRED"):require_diversity("2027-01-02",rows)
        for d,e in rows:
            d["analysis"]=e["horse"]+" rallied despite a wide trip and returns to dirt."
        self.assertEqual(audit("2027-01-02",rows),[])
    def test_figure_genuinely_only_source(self):
        self.assertEqual(audit("2027-01-02",[fixture(i,history=False) for i in range(4)]),[])
    def test_prior_edition_and_holds(self):
        rows=[fixture(i) for i in range(8)]
        self.assertEqual(audit("2027-01-01",rows),[])
        for d,e in rows[1:]:d["decision"]="HOLD"
        self.assertEqual(audit("2027-01-02",rows),[])
    def test_exact_source_paths_and_figure_detection(self):
        _,e=fixture(1)
        angles=source_angles(e)
        self.assertEqual(angles["trip/trouble"][0],["candidate","history",0,"condition_line"])
        for copy in ("last speed figure","latest figure","a 98 speed rating","posted a 91 last time","an 88 last-out"):
            self.assertTrue(has_speed_figure(copy,e),copy)
        for copy in ("91 days since last start","strong pace and a wide trip","finished runner-up","work in 48 seconds"):
            self.assertFalse(has_speed_figure(copy,e),copy)
    def test_no_cap_on_numerical_rows(self):
        rows=[fixture(i,copy=f"Runner {i} rallied in a wide trip.") for i in range(100)]
        require_diversity("2027-01-02",rows)
        self.assertEqual(len(rows),100)
if __name__=="__main__":unittest.main()
