#pragma once

#include <cmath>

/**
 * Pure coordinate & unit conversion between Standread deterministic simulation
 * (RH Y-up metres, home attacks -z, facingYaw = atan2(-vx, -vz)) and Unreal Engine 5.8.3
 * (LH Z-up centimetres, +X forward, +Y right, +Z up).
 *
 * Handedness inversion (det = -1) negates yaw angle:
 *   UE.X = -Sim.z * 100.0
 *   UE.Y =  Sim.x * 100.0
 *   UE.Z =  Sim.y * 100.0
 *   UE.Yaw = -RadiansToDegrees(Sim.yaw)
 *
 * Verified sanity case: running right (Sim +x, UE +Y) => Sim.yaw = -pi/2 => UE.Yaw = +90 deg.
 */
namespace StandreadCoord
{
    inline constexpr double MetersToCm = 100.0;
    inline constexpr double RadToDeg = 57.2957795130823208768;
    inline constexpr double BallRadiusCm = 11.0; // Matches lib/league/laws.ts BALL.radius = 0.11m

    struct FVec3d
    {
        double X = 0.0;
        double Y = 0.0;
        double Z = 0.0;
    };

    inline FVec3d SimToUEPosition(double SimX, double SimY, double SimZ)
    {
        return { -SimZ * MetersToCm, SimX * MetersToCm, SimY * MetersToCm };
    }

    inline FVec3d SimToUEVelocity(double SimVx, double SimVy, double SimVz)
    {
        return { -SimVz * MetersToCm, SimVx * MetersToCm, SimVy * MetersToCm };
    }

    inline double SimToUEYawDegrees(double SimYawRad)
    {
        return -SimYawRad * RadToDeg;
    }

    inline bool IsInputVectorValid(double X, double Z, double StatePrecision = 1e9)
    {
        if (!std::isfinite(X) || !std::isfinite(Z)) return false;
        const double Len = std::hypot(X, Z);
        return Len <= 1.0 + (1.0 / StatePrecision);
    }

    inline bool IsFnv1aHashHex(const char* Str, size_t Len)
    {
        if (Str == nullptr || Len != 8) return false;
        for (size_t i = 0; i < Len; ++i)
        {
            const char c = Str[i];
            const bool Ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
            if (!Ok) return false;
        }
        return true;
    }
}

