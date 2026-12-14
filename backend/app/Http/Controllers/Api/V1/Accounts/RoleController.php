<?php

namespace App\Http\Controllers\Api\V1\Accounts;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Support\RoleCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** ตารางสิทธิ์ของ role (Role Permission Table) Feature 1 */
class RoleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $names = Role::query()->pluck('name', 'code');

        return response()->json([
            'data' => array_map(fn (array $role) => [...$role, 'name' => $names[$role['code']] ?? $role['code']], RoleCatalog::table()),
            'assignable_roles' => RoleCatalog::assignableBy($request->user()->roleCode()),
        ]);
    }
}
