import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('labels',Path(__file__).with_name('refine-shattered-labels.py'))
labels=importlib.util.module_from_spec(spec)
spec.loader.exec_module(labels)

def ring(points):
    return [{'x':x,'y':y} for x,y in points]

class AnchorTests(unittest.TestCase):
    def test_square_center(self):
        polygon={'outer':ring([(0,0),(20,0),(20,20),(0,20)]),'holes':[]}
        p,d=labels.interior_anchor(polygon)
        self.assertEqual(p,{'x':10.0,'y':10.0})
        self.assertEqual(d,10)

    def test_hole_is_excluded(self):
        polygon={'outer':ring([(0,0),(20,0),(20,20),(0,20)]),'holes':[ring([(6,6),(14,6),(14,14),(6,14)])]}
        p,d=labels.interior_anchor(polygon)
        self.assertGreater(d,3)
        self.assertFalse(labels.inside_ring(p['x'],p['y'],polygon['holes'][0]))

    def test_concave_polygon_center_does_not_fall_in_water(self):
        polygon={'outer':ring([(0,0),(20,0),(20,4),(4,4),(4,20),(0,20)]),'holes':[]}
        p,d=labels.interior_anchor(polygon)
        self.assertGreater(d,2)
        self.assertTrue(labels.inside_ring(p['x'],p['y'],polygon['outer']))

    def test_deterministic_generated_files(self):
        for path,content in labels.generated():
            self.assertEqual(path.read_text(),content)

if __name__=='__main__': unittest.main()
