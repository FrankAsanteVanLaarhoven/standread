#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include "StandreadCoordTransform.h"

struct LocomotionPose {
    double Speed;
    double SpeedRatio;
    double BobZCm;
    double LeanPitchDeg;
};

static LocomotionPose ComputeLocomotion(double Vx, double Vz, double& StridePhase) {
    const double Speed = std::sqrt(Vx * Vx + Vz * Vz);
    const double SpeedRatio = std::clamp(Speed / 8.5, 0.0, 1.0);
    StridePhase += Speed * 0.14;
    const double BobZ = std::fabs(std::sin(StridePhase)) * SpeedRatio * 6.5;
    const double LeanPitch = -SpeedRatio * 10.0;
    return {Speed, SpeedRatio, BobZ, LeanPitch};
}

int main() {
    double phase = 0.0;

    // 1. Stationary player: zero lean and zero stride bob
    const auto idle = ComputeLocomotion(0.0, 0.0, phase);
    assert(idle.SpeedRatio == 0.0);
    assert(idle.BobZCm == 0.0);
    assert(idle.LeanPitchDeg == 0.0);

    // 2. Cruise & extreme overspeed clamping bounds [-10 deg, 0 deg] and [0, 6.5 cm]
    for (int i = 0; i < 60; ++i) {
        const auto sprint = ComputeLocomotion(6.0, -8.5, phase);
        assert(sprint.SpeedRatio == 1.0);
        assert(sprint.LeanPitchDeg >= -10.0 && sprint.LeanPitchDeg <= 0.0);
        assert(sprint.BobZCm >= 0.0 && sprint.BobZCm <= 6.5 + 1e-9);
    }

    // 3. Coordinate transform round-trip fidelity (cm <-> m)
    const double simX = 17.25;
    const double simY = 0.11;
    const double simZ = -31.50;
    const auto ue = StandreadCoord::SimToUEPosition(simX, simY, simZ);
    assert(std::fabs((-ue.X / 100.0) - simZ) < 1e-9);
    assert(std::fabs((ue.Y / 100.0) - simX) < 1e-9);
    assert(std::fabs((ue.Z / 100.0) - simY) < 1e-9);

    std::printf("PASS: Standread locomotion clamping & coordinate round-trip C++20 unit tests\n");
    return 0;
}

