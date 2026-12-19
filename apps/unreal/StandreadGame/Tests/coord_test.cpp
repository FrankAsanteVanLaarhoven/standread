#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>
#include "StandreadCoordTransform.h"

static bool Near(double a, double b, double eps = 1e-6) {
    return std::fabs(a - b) < eps;
}

int main() {
    // 1. Origin and axes (Home attacks Sim -z => UE +X; Right Sim +x => UE +Y; Up Sim +y => UE +Z)
    auto p0 = StandreadCoord::SimToUEPosition(0, 0, 0);
    assert(Near(p0.X, 0) && Near(p0.Y, 0) && Near(p0.Z, 0));

    auto pr = StandreadCoord::SimToUEPosition(10, 0, 0);
    assert(Near(pr.X, 0) && Near(pr.Y, 1000.0) && Near(pr.Z, 0));

    auto pf = StandreadCoord::SimToUEPosition(0, 0.11, -20);
    assert(Near(pf.X, 2000.0) && Near(pf.Y, 0) && Near(pf.Z, 11.0));

    // 2. Handedness-inverted yaw test (D1 fix verified against lib/league/motor.ts)
    const double Pi = 3.14159265358979323846;
    assert(Near(StandreadCoord::SimToUEYawDegrees(0.0), 0.0));          // Sim -z => UE +X (0 deg)
    assert(Near(StandreadCoord::SimToUEYawDegrees(-Pi / 2.0), 90.0));   // Sim +x => UE +Y (+90 deg)
    assert(Near(StandreadCoord::SimToUEYawDegrees(Pi / 2.0), -90.0));   // Sim -x => UE -Y (-90 deg)
    assert(Near(StandreadCoord::SimToUEYawDegrees(Pi), -180.0));        // Sim +z => UE -X (-180 deg)

    // 3. Input vector validation (positive + negative controls)
    assert(StandreadCoord::IsInputVectorValid(0.0, -1.0));
    assert(StandreadCoord::IsInputVectorValid(0.6, -0.8));
    assert(!StandreadCoord::IsInputVectorValid(1.0, 1.0));
    assert(!StandreadCoord::IsInputVectorValid(std::numeric_limits<double>::quiet_NaN(), 0.0));
    assert(!StandreadCoord::IsInputVectorValid(std::numeric_limits<double>::infinity(), 0.0));

    // 4. FNV-1a 8-char lowercase hex hash validation (positive + negative controls)
    assert(StandreadCoord::IsFnv1aHashHex("90be01ac", 8));
    assert(!StandreadCoord::IsFnv1aHashHex("90BE01AC", 8)); // uppercase rejected
    assert(!StandreadCoord::IsFnv1aHashHex("90be01a", 7));  // too short
    assert(!StandreadCoord::IsFnv1aHashHex("90be01acff", 10)); // too long

    std::printf("PASS: StandreadCoordTransform C++ unit tests (axes, handedness yaw D1, input bounds, FNV-1a hash)\n");
    return 0;
}
